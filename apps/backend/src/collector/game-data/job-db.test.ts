import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FakeGameDataSource, type FakeSourceState } from '../../testing/fake-game-data-source.js';
import { buildTables, buildTree } from '../../testing/game-data-fixture.js';
import { createTestDatabase, SKIP_DB_TESTS, type TestDatabase } from '../../testing/test-database.js';
import { runGameDataJob } from './job.js';

const SCHEMA_DATE = 1_765_400_000;

describe.skipIf(SKIP_DB_TESTS)('the game-data job against Postgres', () => {
    let test: TestDatabase;
    let source: FakeGameDataSource;

    beforeAll(async () => {
        test = await createTestDatabase();
    });

    afterAll(async () => {
        await test.close();
    });

    beforeEach(async () => {
        await sql`TRUNCATE game_data_snapshots RESTART IDENTITY CASCADE`.execute(test.db);
        source = new FakeGameDataSource({
            patchVersion: '9.0.0.1',
            schemaCreatedAt: SCHEMA_DATE,
            treeVersion: '9.0.0',
            tables: buildTables(),
            tree: buildTree(),
        });
    });

    const run = (force = false) => runGameDataJob({ db: test.db, source, force });

    function change(state: Partial<FakeSourceState>): void {
        source.state = { ...source.state, ...state };
        source.calls.length = 0;
    }

    async function snapshots() {
        return test.db.selectFrom('game_data_snapshots').select(['id', 'patch_version', 'is_current']).orderBy('id').execute();
    }

    async function gemNames(snapshotId: number) {
        return (await test.db.selectFrom('game_gems').select('name').where('snapshot_id', '=', snapshotId).execute()).map((row) => row.name);
    }

    it('checks the version, reads and validates the tables, and stores a current snapshot', async () => {
        const result = await run();

        expect(result).toMatchObject({ status: 'loaded', patchVersion: '9.0.0.1', counts: { gems: 325, questRewards: 28, areas: 66, ascendancyNodes: 120 } });
        expect(source.calls).toEqual(['version', 'schema', 'tree version', 'tables', 'tree']);
        expect(await snapshots()).toEqual([{ id: 1, patch_version: '9.0.0.1', is_current: true }]);
        expect(await test.db.selectFrom('game_passive_trees').select('snapshot_id').execute()).toEqual([{ snapshot_id: 1 }]);
        expect(await test.db.selectFrom('game_quest_rewards').select(['quest', 'gem_level']).where('quest', '=', 'Vault Test').execute()).toEqual([
            { quest: 'Vault Test', gem_level: 12 },
        ]);
    });

    it('downloads nothing more when the patch, schema and tree are the ones stored, unless forced', async () => {
        await run();
        change({});

        expect(await run()).toEqual({ status: 'unchanged', patchVersion: '9.0.0.1' });
        expect(source.calls).toEqual(['version', 'schema', 'tree version']);

        expect((await run(true)).status).toBe('loaded');
        expect(await snapshots()).toEqual([{ id: 2, patch_version: '9.0.0.1', is_current: true }]);
    });

    it('swaps to a new patch and keeps the old patch as a non-current snapshot', async () => {
        await run();
        change({ patchVersion: '9.0.0.2', tables: buildTables(['Brand New Spell']) });

        expect((await run()).status).toBe('loaded');
        expect(await snapshots()).toEqual([
            { id: 1, patch_version: '9.0.0.1', is_current: false },
            { id: 2, patch_version: '9.0.0.2', is_current: true },
        ]);
        expect(await gemNames(2)).toContain('Brand New Spell');
        expect(await gemNames(1)).not.toContain('Brand New Spell');
    });

    it('replaces the snapshot of the same patch when only the schema changed', async () => {
        await run();
        change({ schemaCreatedAt: SCHEMA_DATE + 3_600 });

        expect((await run()).status).toBe('loaded');
        expect(await snapshots()).toEqual([{ id: 2, patch_version: '9.0.0.1', is_current: true }]);
    });

    async function storedJson() {
        const row = await test.db.selectFrom('game_data_snapshots').select('counts').where('is_current', '=', true).executeTakeFirstOrThrow();

        return row.counts as { warnings: string[]; rowLengthMismatches: unknown[] };
    }

    it('records a row-length mismatch per table, and a schema fix for the same patch reloads without it', async () => {
        change({ mismatches: [{ table: 'QuestRewards', fileBytes: 224, schemaBytes: 208 }] });

        expect(await run()).toMatchObject({ status: 'loaded', warnings: ['QuestRewards: rows are 224 bytes, the schema says 208'] });
        expect(await storedJson()).toMatchObject({
            warnings: ['QuestRewards: rows are 224 bytes, the schema says 208'],
            rowLengthMismatches: [{ table: 'QuestRewards', fileBytes: 224, schemaBytes: 208, affects: ['questRewards'] }],
        });

        // The same patch and schema: still nothing to do, even with the mismatch.
        change({});
        expect(await run()).toEqual({ status: 'unchanged', patchVersion: '9.0.0.1' });

        // dat-schema publishes a fixed layout: same patch, newer schema, rows now match.
        change({ schemaCreatedAt: SCHEMA_DATE + 86_400, mismatches: [] });

        expect(await run()).toMatchObject({ status: 'loaded', warnings: [] });
        expect(source.calls).toEqual(['version', 'schema', 'tree version', 'tables', 'tree']);
        expect(await snapshots()).toEqual([{ id: 2, patch_version: '9.0.0.1', is_current: true }]);
        expect(await storedJson()).toMatchObject({ warnings: [], rowLengthMismatches: [] });
    });

    it('stores the item ids by name, and loads the same patch again when its snapshot predates them', async () => {
        await run();

        const ids = () => test.db.selectFrom('game_base_items').select('metadata_id').where('name', '=', 'Fixture Ring').execute();

        expect(await ids()).toEqual([{ metadata_id: 'Metadata/Items/Rings/Fixture' }]);

        // A snapshot from a version that did not extract them yet.
        await sql`DELETE FROM game_base_items`.execute(test.db);
        await sql`UPDATE game_data_snapshots SET counts = counts #- '{counts,baseItems}'`.execute(test.db);

        expect((await run()).status).toBe('loaded');
        expect(await ids()).toHaveLength(1);
        expect((await run()).status).toBe('unchanged');
    });

    it('keeps the old snapshot current when the new patch fails validation', async () => {
        await run();

        const tables = buildTables();

        change({ patchVersion: '9.0.0.2', tables: { ...tables, SkillGems: tables.SkillGems.map((row) => ({ ...row, CraftingLevel: 4_000 })) } });

        const result = await run();

        expect(result).toMatchObject({ status: 'rejected', patchVersion: '9.0.0.2', problems: ['Gem tiers out of range'] });
        expect(await snapshots()).toEqual([{ id: 1, patch_version: '9.0.0.1', is_current: true }]);
    });

    it('keeps the old snapshot current when a table no longer parses, or the schema format changed', async () => {
        await run();

        const tables = buildTables();

        change({ patchVersion: '9.0.0.2', tables: { ...tables, Quest: tables.Quest.map((row) => ({ ...row, Act: 'one' })) } });

        expect(await run()).toMatchObject({ status: 'rejected', problems: [expect.stringMatching(/^Table Quest does not match/)] });

        change({ patchVersion: '9.0.0.2', tables, schemaVersion: 8 });

        expect(await run()).toMatchObject({ status: 'rejected', problems: ["The schema's format is 8; this code reads 7"] });
        expect(source.calls).not.toContain('tables');
        expect(await snapshots()).toEqual([{ id: 1, patch_version: '9.0.0.1', is_current: true }]);
    });

    it('reports a failed download as a result and keeps the old snapshot', async () => {
        await run();
        change({ patchVersion: '9.0.0.2', failTables: true });

        expect(await run()).toEqual({ status: 'failed', error: 'Game data load failed: Download failed: 503 https://cdn.example.invalid/_.index.bin' });
        expect(await snapshots()).toEqual([{ id: 1, patch_version: '9.0.0.1', is_current: true }]);
    });

    it('stores nothing when the very first load is rejected', async () => {
        change({ tree: { classes: 'none', nodes: {} } });

        expect(await run()).toMatchObject({ status: 'rejected', problems: [expect.stringMatching(/^Passive tree does not match/)] });
        expect(await snapshots()).toEqual([]);
    });
});
