import type { Game } from '@poelens/shared';
import type { Kysely } from 'kysely';
import type { Database } from '../../db/schema.js';
import { SUPPORTED_SCHEMA_VERSION } from './dat.js';
import { extractGameData } from './extract.js';
import { toMismatchWarning } from './mismatch.js';
import type { GameDataSource } from './source.js';
import { loadCurrentSnapshot, saveSnapshot, type SnapshotIdentity, type StoredSnapshot } from './store.js';
import { parseTables, TABLE_SPECS } from './tables.js';
import { toAscendancyNodes } from './tree.js';
import { toCounts, type GameDataCounts } from './types.js';
import { MINIMUM_COUNTS, validateGameData } from './validate.js';

const GAME: Game = 'poe2';

export interface GameDataJobOptions {
    db: Kysely<Database>;
    source: GameDataSource;
    /** Loads even when the current snapshot already has this patch, schema and tree. */
    force?: boolean;
    signal?: AbortSignal;
}

/**
 * - `unchanged`: the current snapshot already has this patch, schema and tree; nothing was downloaded.
 * - `loaded`: a new snapshot is current.
 * - `rejected`: the new data failed validation; the old snapshot stays current.
 * - `failed`: a download or the database failed; the old snapshot stays current.
 */
export type GameDataJobResult =
    | { status: 'unchanged'; patchVersion: string }
    | { status: 'loaded'; patchVersion: string; counts: GameDataCounts; warnings: string[] }
    | { status: 'rejected'; patchVersion: string; problems: string[]; warnings: string[] }
    | { status: 'failed'; error: string };

/** False for a snapshot stored by a version that extracted less than this one does: it is loaded again to fill in the rest. */
function hasEveryKind(snapshot: StoredSnapshot): boolean {
    return Object.keys(MINIMUM_COUNTS).every((kind) => snapshot.counts?.[kind as keyof GameDataCounts] !== undefined);
}

function isSame(current: StoredSnapshot | null, next: SnapshotIdentity): boolean {
    return (
        current !== null &&
        hasEveryKind(current) &&
        current.patchVersion === next.patchVersion &&
        current.schemaCreatedAt.getTime() === next.schemaCreatedAt.getTime() &&
        current.treeVersion === next.treeVersion
    );
}

async function load(options: GameDataJobOptions): Promise<GameDataJobResult> {
    const { db, source, signal } = options;
    const patchVersion = await source.fetchPatchVersion(signal);
    const schema = await source.fetchSchema(signal);
    const identity = { patchVersion, schemaCreatedAt: new Date(schema.createdAt * 1000), treeVersion: await source.fetchTreeVersion(signal) };
    const current = await loadCurrentSnapshot(db, GAME);

    if (!options.force && isSame(current, identity)) return { status: 'unchanged', patchVersion };

    if (schema.version !== SUPPORTED_SCHEMA_VERSION) {
        return {
            status: 'rejected',
            patchVersion,
            problems: [`The schema's format is ${schema.version}; this code reads ${SUPPORTED_SCHEMA_VERSION}`],
            warnings: [],
        };
    }

    const { tables: raw, mismatches } = await source.readTables(patchVersion, schema, TABLE_SPECS, signal);
    const warnings = mismatches.map(toMismatchWarning);
    const parsed = parseTables(raw);
    const tree = await source.fetchTree(identity.treeVersion, signal);
    const ascendancy = toAscendancyNodes(tree);

    if ('problems' in parsed || 'problems' in ascendancy) {
        return {
            status: 'rejected',
            patchVersion,
            problems: [...('problems' in parsed ? parsed.problems : []), ...('problems' in ascendancy ? ascendancy.problems : [])],
            warnings,
        };
    }

    const data = extractGameData(parsed.tables, ascendancy.nodes);
    const problems = validateGameData(data, current?.counts ?? null);

    if (problems.length) return { status: 'rejected', patchVersion, problems, warnings };

    await saveSnapshot(db, { game: GAME, ...identity, data, tree, mismatches });

    return { status: 'loaded', patchVersion, counts: toCounts(data), warnings };
}

/**
 * One game-data check: find the current patch, and when it (or the schema, or the passive tree) is newer than the
 * current snapshot, read the tables, validate them and store a new snapshot. Never throws: a failure is a result, and
 * the old snapshot stays current whatever happens.
 */
export async function runGameDataJob(options: GameDataJobOptions): Promise<GameDataJobResult> {
    try {
        return await load(options);
    } catch (error) {
        return { status: 'failed', error: 'Game data load failed: ' + (error instanceof Error ? error.message : String(error)).slice(0, 300) };
    }
}

/** One line for the log. */
export function describeResult(result: GameDataJobResult): string {
    switch (result.status) {
        case 'unchanged':
            return `Game data unchanged at patch ${result.patchVersion}`;
        case 'loaded':
            return (
                `Game data loaded for patch ${result.patchVersion}: ${JSON.stringify(result.counts)}` +
                (result.warnings.length ? `; warnings: ${result.warnings.join('; ')}` : '')
            );
        case 'rejected':
            return `Game data for patch ${result.patchVersion} rejected, the previous snapshot stays: ${result.problems.join('; ')}`;
        case 'failed':
            return result.error + '; the previous snapshot stays';
    }
}
