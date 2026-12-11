import { describe, expect, it } from 'vitest';
import { DatError, findSchemaTable, readDatTable, type DatSchema, type DatSchemaTable } from './dat.js';

/**
 * A hand-built `.datc64` file: a row count, fixed-size rows, eight 0xBB bytes, then the variable data that strings and
 * arrays point into (offsets count from the start of the 0xBB marker).
 */
const NULL_ROW = 0xfefefefe;
const MAGIC = Buffer.alloc(8, 0xbb);

const column = (name: string | null, type: string, array = false) => ({ name, type, array, interval: false });

const TABLE: DatSchemaTable = {
    name: 'Things',
    validFor: 2,
    columns: [
        column('Id', 'string'),
        column('Count', 'i32'),
        column('Enabled', 'bool'),
        column('Parent', 'foreignrow'),
        column('Children', 'foreignrow', true),
        column(null, 'array', true),
        column('Small', 'i16'),
    ],
};

/** Fixed row: string 8 + i32 4 + bool 1 + foreignrow 16 + array 16 + unknown array 16 + i16 2. */
const ROW_LENGTH = 63;

interface ThingRow {
    id: string;
    count: number;
    enabled: boolean;
    parent: number | null;
    children: number[];
    small: number;
}

function toDatFile(rows: ThingRow[], extraBytesPerRow = 0): Uint8Array {
    const rowLength = ROW_LENGTH + extraBytesPerRow;
    const fixed = Buffer.alloc(rows.length * rowLength);
    const variable: Buffer[] = [MAGIC];
    let variableLength = MAGIC.length;

    function appendVariable(bytes: Buffer): number {
        const offset = variableLength;

        variable.push(bytes);
        variableLength += bytes.length;

        return offset;
    }

    rows.forEach((row, index) => {
        let at = index * rowLength;
        const text = Buffer.concat([Buffer.from(row.id, 'utf16le'), Buffer.alloc(4)]);
        const children = Buffer.alloc(row.children.length * 16);

        row.children.forEach((child, childIndex) => children.writeUInt32LE(child, childIndex * 16));
        fixed.writeUInt32LE(appendVariable(text), at);
        fixed.writeInt32LE(row.count, (at += 8));
        fixed.writeUInt8(row.enabled ? 1 : 0, (at += 4));
        fixed.writeUInt32LE(row.parent ?? NULL_ROW, (at += 1));
        fixed.writeUInt32LE(row.children.length, (at += 16));
        fixed.writeUInt32LE(row.children.length ? appendVariable(children) : 0, at + 8);
        // The column of unknown element type stays empty: length 0.
        fixed.writeInt16LE(row.small, (at += 32));
    });

    const count = Buffer.alloc(4);

    count.writeUInt32LE(rows.length);

    return new Uint8Array(Buffer.concat([count, fixed, ...variable]));
}

const ROWS: ThingRow[] = [
    { id: 'First', count: 7, enabled: true, parent: null, children: [1], small: -3 },
    { id: 'Second thing', count: -2, enabled: false, parent: 0, children: [0, 1], small: 12 },
];

describe('readDatTable', () => {
    it('reads the named columns at the offsets the schema implies, skipping columns it cannot read', async () => {
        const read = await readDatTable(toDatFile(ROWS), TABLE, ['Id', 'Count', 'Enabled', 'Parent', 'Children', 'Small']);

        expect(read.rowLengthMismatch).toBeNull();
        expect(read.rows).toEqual([
            { _index: 0, Id: 'First', Count: 7, Enabled: true, Parent: null, Children: [1], Small: -3 },
            { _index: 1, Id: 'Second thing', Count: -2, Enabled: false, Parent: 0, Children: [0, 1], Small: 12 },
        ]);
    });

    it('reports rows longer than the schema, which still reads the columns before the difference', async () => {
        const read = await readDatTable(toDatFile(ROWS, 16), TABLE, ['Id', 'Small']);

        expect(read.rowLengthMismatch).toEqual({ file: ROW_LENGTH + 16, schema: ROW_LENGTH });
        expect(read.rows.map((row) => row['Small'])).toEqual([-3, 12]);
    });

    it('refuses a column the schema does not have, or one it can only skip', async () => {
        await expect(readDatTable(toDatFile(ROWS), TABLE, ['Missing'])).rejects.toThrow(new DatError('Column not readable: Things.Missing'));
        await expect(readDatTable(toDatFile(ROWS), { ...TABLE, columns: [...TABLE.columns, column('Later', 'i32')] }, ['Later'])).rejects.toThrow(
            'Column past the end of the row: Things.Later',
        );
    });
});

describe('findSchemaTable', () => {
    it('prefers the PoE2 version of a table', () => {
        const schema: DatSchema = { version: 7, createdAt: 0, tables: [{ ...TABLE, validFor: 1, columns: [] }, TABLE] };

        expect(findSchemaTable(schema, 'Things')).toBe(TABLE);
    });
});
