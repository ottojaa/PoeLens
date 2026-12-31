import { DatError, DatSchemaSchema, findSchemaTable, readDatTable, type DatSchema } from './dat.js';
import type { RowLengthMismatch } from './mismatch.js';
import type { RawTables, TableSpec } from './tables.js';

/**
 * Where game data comes from. The real one reads GGG's patch CDN (the game's own tables, read-only), dat-schema's
 * release for the table layouts, and GGG's passive-tree export; tests pass a fake.
 */
export interface GameDataSource {
    /** The current PoE2 patch, e.g. "1.0.0.2". */
    fetchPatchVersion(signal?: AbortSignal): Promise<string>;
    fetchSchema(signal?: AbortSignal): Promise<DatSchema>;
    /** The newest tag of the passive-tree export, e.g. "1.0.0". */
    fetchTreeVersion(signal?: AbortSignal): Promise<string>;
    fetchTree(version: string, signal?: AbortSignal): Promise<unknown>;
    /** Each table's rows, with only the columns asked for, and the tables whose row length the schema gets wrong. */
    readTables(
        patchVersion: string,
        schema: DatSchema,
        specs: TableSpec[],
        signal?: AbortSignal,
    ): Promise<{ tables: RawTables; mismatches: RowLengthMismatch[] }>;
}

/** The PoE2 patch server's current version, as a URL ending in it; a third-party service, the only machine-readable one known. */
export const VERSION_URL = 'https://ggpk.exposed/version?poe=2';
export const SCHEMA_URL = 'https://github.com/poe-tool-dev/dat-schema/releases/download/latest/schema-poe2.min.json';
export const TREE_TAGS_URL = 'https://api.github.com/repos/grindinggear/poe2-skilltree-export/tags?per_page=100';
const CDN_ROOT = 'https://patch-poe2.poecdn.com/';
const BUNDLES_DIR = 'Bundles2';

/** The tables' language folder for English in PoE2. */
const TABLES_DIR = 'Data/Balance';

/** Long: the bundle index alone is about 140 MB. */
const DOWNLOAD_TIMEOUT_MS = 5 * 60_000;

/** The pause between two CDN downloads: a load fetches about twenty bundles, and the CDN blocks bursts for a while. */
export const CDN_GAP_MS = 1_000;

export function toTreeUrl(version: string): string {
    return `https://raw.githubusercontent.com/grindinggear/poe2-skilltree-export/${encodeURIComponent(version)}/data.json`;
}

/**
 * "https://patch-poe2.poecdn.com/1.0.0.2/" (or the bare version) → "1.0.0.2". The number of parts varies by patch
 * (1.0.1.2.3 has five), and the version must be the whole last part of the address: a piece of it names a patch that
 * does not exist.
 */
export function toPatchVersion(body: string): string {
    const version = /^(?:https?:\/\/\S+\/)?(\d+(?:\.\d+){2,})\/?$/.exec(body.trim())?.[1];

    if (!version) throw new Error('Unexpected patch version answer: ' + body.slice(0, 100));

    return version;
}

/** The highest version-looking tag: "1.0.0" beats "0.5.5" and "0.10.0" beats "0.9.0". */
export function toNewestTag(tags: { name: string }[]): string {
    const versions = tags.map((tag) => tag.name).filter((name) => /^\d+(\.\d+)*$/.test(name));
    const parts = (name: string) => name.split('.').map(Number);
    const newest = versions.sort((a, b) => compareParts(parts(b), parts(a)))[0];

    if (!newest) throw new Error('No version tags in the passive tree export');

    return newest;
}

function compareParts(a: number[], b: number[]): number {
    for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
        const difference = (a[index] ?? 0) - (b[index] ?? 0);

        if (difference) return difference;
    }

    return 0;
}

export interface CdnSourceOptions {
    userAgent: string;
    fetchImpl?: typeof fetch;
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createCdnGameDataSource(options: CdnSourceOptions): GameDataSource {
    const fetchImpl = options.fetchImpl ?? fetch;

    async function get(url: string, signal?: AbortSignal): Promise<Response> {
        const timeout = AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS);
        const response = await fetchImpl(url, { headers: { 'user-agent': options.userAgent }, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });

        if (!response.ok) throw new Error(`Download failed: ${response.status} ${url}`);

        return response;
    }

    return {
        fetchPatchVersion: async (signal) => toPatchVersion(await (await get(VERSION_URL, signal)).text()),
        fetchSchema: async (signal) => DatSchemaSchema.parse(await (await get(SCHEMA_URL, signal)).json()),
        fetchTreeVersion: async (signal) => toNewestTag((await (await get(TREE_TAGS_URL, signal)).json()) as { name: string }[]),
        fetchTree: async (version, signal) => (await get(toTreeUrl(version), signal)).json(),
        readTables: (patchVersion, schema, specs, signal) => {
            let downloads = 0;

            async function fetchFile(name: string): Promise<Uint8Array> {
                if (downloads++ > 0) await sleep(CDN_GAP_MS);

                return new Uint8Array(await (await get(`${CDN_ROOT}${patchVersion}/${BUNDLES_DIR}/${name}`, signal)).arrayBuffer());
            }

            return readCdnTables(fetchFile, schema, specs);
        },
    };
}

/**
 * Reads tables through the bundle index: the index says which bundle holds a file, and only those bundles are
 * downloaded. Nothing is cached between tables, so memory stays at the index plus one bundle.
 */
async function readCdnTables(fetchFile: (name: string) => Promise<Uint8Array>, schema: DatSchema, specs: TableSpec[]) {
    // ESM-only, like pathofexile-dat/dat.js (see loadDatLib).
    const { FileLoader } = await import('pathofexile-dat/bundles.js');
    const loader = await FileLoader.create({ fetchFile });
    const tables: Record<string, Record<string, unknown>[]> = {};
    const mismatches: RowLengthMismatch[] = [];

    for (const spec of specs) {
        const table = findSchemaTable(schema, spec.name);

        if (!table) throw new DatError('Table missing from the schema: ' + spec.name);

        const read = await readDatTable(await loader.getFileContents(`${TABLES_DIR}/${spec.name}.datc64`), table, spec.columns);

        if (read.rowLengthMismatch) mismatches.push({ table: spec.name, fileBytes: read.rowLengthMismatch.file, schemaBytes: read.rowLengthMismatch.schema });

        tables[spec.name] = read.rows;
    }

    return { tables: tables as RawTables, mismatches };
}
