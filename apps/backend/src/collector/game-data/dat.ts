import { z } from 'zod';

/**
 * Reads named columns out of a `.datc64` game table, laid out by poe-tool-dev/dat-schema. The schema lists every column
 * in order with its type, so a column's offset is the sum of the sizes before it; only the columns asked for are read.
 */

/** The part of dat-schema's JSON release (`schema-poe2.min.json`) this code reads. */
export const DatSchemaSchema = z.object({
    version: z.number(),
    /** Unix seconds. */
    createdAt: z.number(),
    tables: z.array(
        z.object({
            name: z.string(),
            /** A bit set: 1 PoE1, 2 PoE2. */
            validFor: z.number(),
            columns: z.array(z.object({ name: z.string().nullable(), type: z.string(), array: z.boolean(), interval: z.boolean() })),
        }),
    ),
});

export type DatSchema = z.infer<typeof DatSchemaSchema>;
export type DatSchemaTable = DatSchema['tables'][number];
type DatSchemaColumn = DatSchemaTable['columns'][number];

/** The schema format this reader understands; dat-schema bumps it when the JSON's shape changes. */
export const SUPPORTED_SCHEMA_VERSION = 7;

const VALID_FOR_POE2 = 2;

type DatLib = typeof import('pathofexile-dat/dat.js');
type Header = Parameters<DatLib['readColumn']>[0];
type HeaderType = Header['type'];

let datLib: Promise<DatLib> | undefined;

/**
 * pathofexile-dat is ESM-only and its decompressor (ooz-wasm) uses top-level await, so this CommonJS build can only load
 * it with `import()`; `require` would throw. Loaded once, on first use.
 */
export function loadDatLib(): Promise<DatLib> {
    datLib ??= import('pathofexile-dat/dat.js');

    return datLib;
}

export class DatError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'DatError';
    }
}

const INTEGER_TYPES: Record<string, { unsigned: boolean; size: number }> = {
    u16: { unsigned: true, size: 2 },
    u32: { unsigned: true, size: 4 },
    i16: { unsigned: false, size: 2 },
    i32: { unsigned: false, size: 4 },
    // An enum value is stored as a 32-bit index.
    enumrow: { unsigned: false, size: 4 },
};

/** The reader's description of a column. An array of unknown element type (`array`) can be skipped but not read. */
function toHeaderType(column: DatSchemaColumn): HeaderType {
    const base = { array: column.array, interval: column.interval };
    const integer = INTEGER_TYPES[column.type];

    if (integer) return { ...base, integer };

    switch (column.type) {
        case 'f32':
            return { ...base, decimal: { size: 4 } };
        case 'string':
            return { ...base, string: {} };
        case 'bool':
            return { ...base, boolean: {} };
        case 'row':
        case 'foreignrow':
            return { ...base, key: { foreign: column.type === 'foreignrow' } };
        case 'array':
            if (column.array) return base;
    }

    throw new DatError('Unknown column type: ' + column.type);
}

function isReadable(type: HeaderType): boolean {
    return Boolean(type.integer || type.decimal || type.string || type.boolean || type.key);
}

/** The PoE2 version of a table when the schema has one per game. */
export function findSchemaTable(schema: DatSchema, name: string): DatSchemaTable | undefined {
    const tables = schema.tables.filter((table) => table.name === name);

    return tables.find((table) => (table.validFor & VALID_FOR_POE2) !== 0) ?? tables[0];
}

export interface TableRead {
    /** One object per row: `_index` (the row number other tables refer to) and each column asked for. */
    rows: Record<string, unknown>[];
    /** Set when the file's rows are longer or shorter than the schema says: the schema may lag the patch. */
    rowLengthMismatch: { file: number; schema: number } | null;
}

/** Reads `columns` from a `.datc64` file. Throws a `DatError` when a column is missing, unreadable or past a row's end. */
export async function readDatTable(bytes: Uint8Array, table: DatSchemaTable, columns: readonly string[]): Promise<TableRead> {
    const lib = await loadDatLib();
    const dat = lib.readDatFile('.datc64', bytes);
    const wanted = new Map<string, Header>();
    let offset = 0;

    for (const column of table.columns) {
        const header: Header = { offset, type: toHeaderType(column) };

        if (column.name && columns.includes(column.name)) wanted.set(column.name, header);

        offset += lib.getHeaderLength(header, dat);
    }

    const read = columns.map((name) => {
        const header = wanted.get(name);

        if (!header || !isReadable(header.type)) throw new DatError(`Column not readable: ${table.name}.${name}`);

        if (dat.rowCount > 0 && header.offset + lib.getHeaderLength(header, dat) > dat.rowLength) {
            throw new DatError(`Column past the end of the row: ${table.name}.${name}`);
        }

        return [name, lib.readColumn(header, dat)] as const;
    });
    const rows = Array.from({ length: dat.rowCount }, (_, index) =>
        Object.fromEntries([['_index', index], ...read.map(([name, values]) => [name, values[index]])]),
    );
    const rowLengthMismatch = dat.rowCount > 0 && offset !== dat.rowLength ? { file: dat.rowLength, schema: offset } : null;

    return { rows, rowLengthMismatch };
}
