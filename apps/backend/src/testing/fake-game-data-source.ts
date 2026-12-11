import type { DatSchema } from '../collector/game-data/dat.js';
import type { RowLengthMismatch } from '../collector/game-data/mismatch.js';
import type { GameDataSource } from '../collector/game-data/source.js';
import type { RawTables } from '../collector/game-data/tables.js';

export interface FakeSourceState {
    patchVersion: string;
    /** Unix seconds, as in the schema file. */
    schemaCreatedAt: number;
    schemaVersion?: number;
    treeVersion: string;
    tables: RawTables;
    tree: unknown;
    /** Tables the read reports as longer or shorter than the schema says, as when dat-schema lags a patch. */
    mismatches?: RowLengthMismatch[];
    /** Makes the table read throw, as a CDN outage would. */
    failTables?: boolean;
}

/** A game-data source over the fixture; tests change `state` between runs and read `calls`. */
export class FakeGameDataSource implements GameDataSource {
    readonly calls: string[] = [];

    constructor(public state: FakeSourceState) {}

    async fetchPatchVersion() {
        this.calls.push('version');

        return this.state.patchVersion;
    }

    async fetchSchema(): Promise<DatSchema> {
        this.calls.push('schema');

        return { version: this.state.schemaVersion ?? 7, createdAt: this.state.schemaCreatedAt, tables: [] };
    }

    async fetchTreeVersion() {
        this.calls.push('tree version');

        return this.state.treeVersion;
    }

    async fetchTree() {
        this.calls.push('tree');

        return this.state.tree;
    }

    async readTables() {
        this.calls.push('tables');

        if (this.state.failTables) throw new Error('Download failed: 503 https://cdn.example.invalid/_.index.bin');

        return { tables: this.state.tables, mismatches: this.state.mismatches ?? [] };
    }
}
