import type { Game } from '@poelens/shared';
import type { Kysely } from 'kysely';
import { fromMismatchWarning, toStoredMismatch, type StoredMismatch } from '../../collector/game-data/mismatch.js';
import type { Database } from '../../db/schema.js';

export interface GameDataVersion {
    snapshotId: number;
    game: Game;
    patchVersion: string;
    treeVersion: string;
    loadedAt: Date;
    /** Rows per table, as stored with the snapshot. */
    counts: Record<string, number>;
    /** What looked off during the load without stopping it. */
    warnings: string[];
    /** Tables the schema measures wrongly for this patch, and the data read through them, which may be misread. */
    rowLengthMismatches: StoredMismatch[];
}

type StoredFields = Pick<GameDataVersion, 'counts' | 'warnings' | 'rowLengthMismatches'>;

/**
 * Snapshots stored before mismatches were recorded have only the warning text; the mismatches are read back from it, so
 * such a snapshot carries its caveats without a reload.
 */
function toStored(value: unknown): StoredFields {
    const stored = (value ?? {}) as Partial<StoredFields>;
    const warnings = stored.warnings ?? [];
    const rowLengthMismatches = stored.rowLengthMismatches ?? warnings.flatMap((warning) => fromMismatchWarning(warning) ?? []).map(toStoredMismatch);

    return { counts: stored.counts ?? {}, warnings, rowLengthMismatches };
}

/** The current snapshot of a game's data, or null before the first load. */
export async function getGameDataVersion(db: Kysely<Database>, game: Game): Promise<GameDataVersion | null> {
    const row = await db
        .selectFrom('game_data_snapshots')
        .select(['id', 'patch_version', 'tree_version', 'loaded_at', 'counts'])
        .where('game', '=', game)
        .where('is_current', '=', true)
        .executeTakeFirst();

    if (!row) return null;

    return { snapshotId: row.id, game, patchVersion: row.patch_version, treeVersion: row.tree_version, loadedAt: row.loaded_at, ...toStored(row.counts) };
}
