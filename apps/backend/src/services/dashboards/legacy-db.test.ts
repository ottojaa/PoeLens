import { BLOCK_TYPES, toDataPanels } from '@poelens/shared';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runCycle } from '../../collector/runtime.js';
import { createPoeNinjaPoe2Adapter } from '../../collector/sources/poe-ninja/poe2.js';
import { createPgCollectorStore } from '../../collector/store-pg.js';
import { seedUser } from '../../testing/auth-helpers.js';
import { FakeNinja } from '../../testing/fake-ninja.js';
import { loadItemId, T } from '../../testing/seed-history.js';
import { createTestDatabase, SKIP_DB_TESTS, type TestDatabase } from '../../testing/test-database.js';
import { getDashboardData, listDashboards, saveDashboard } from './index.js';

/** A panel holding every one of the eight block types dashboards were saved with before Price, List, Text and Heading. */
function toLegacyPanel(divine: number, exalted: number, chaos: number) {
    return {
        id: 'old',
        title: 'Saved before the four blocks',
        x: 0,
        y: 0,
        w: 6,
        h: 30,
        hideOnPhone: true,
        unit: 'exalted',
        blocks: [
            { id: 'i', type: 'item', v: 1, item: divine, display: 'card' },
            { id: 'p', type: 'pair', v: 1, a: divine, b: exalted, name: 'Div in Ex' },
            { id: 'n', type: 'note', v: 1, markdown: '### Links\n- [poe2db](https://poe2db.tw): bases\n\nSell above target.' },
            { id: 'h', type: 'heading', v: 1, text: 'Lists' },
            {
                id: 't',
                type: 'table',
                v: 1,
                category: 'Currency',
                sort: 'price',
                dir: 'desc',
                q: '',
                minLiquidity: 10,
                hideLowConfidence: true,
                columns: ['h24'],
                limit: 6,
            },
            { id: 'm', type: 'movers', v: 1, scope: { group: 'economy' }, window: '24h', limit: 3 },
            {
                id: 's',
                type: 'screener',
                v: 1,
                scope: { categories: ['UniqueWeapons'] },
                windowHours: 3,
                direction: 'up',
                minChangePct: 20,
                minLiquidity: 50,
                minDivine: 1,
                limit: 5,
            },
            { id: 'c', type: 'chart', v: 1, item: chaos, quote: null, range: '7d' },
        ],
    };
}

describe.skipIf(SKIP_DB_TESTS)('a dashboard saved with the old block types', () => {
    let test: TestDatabase;
    let userId: string;
    let legacy: ReturnType<typeof toLegacyPanel>;

    beforeAll(async () => {
        test = await createTestDatabase();
    });

    afterAll(async () => {
        await test.close();
    });

    beforeEach(async () => {
        await sql`TRUNCATE prices, item_keys, items, raw_responses, collector_runs, leagues, dashboards, users RESTART IDENTITY CASCADE`.execute(test.db);
        await runCycle({
            adapter: createPoeNinjaPoe2Adapter({ leagues: ['Forbidden Rites'] }),
            store: createPgCollectorStore(test.db),
            fetcher: new FakeNinja(),
            now: () => new Date(T),
        });
        userId = await seedUser(test.db, { email: 'alice@example.com' });
        legacy = toLegacyPanel(await loadItemId(test.db, 'Divine Orb'), await loadItemId(test.db, 'Exalted Orb'), await loadItemId(test.db, 'Chaos Orb'));
        await test.db
            .insertInto('dashboards')
            .values({ user_id: userId, game: 'poe2', name: 'Old', position: 0, panels: JSON.stringify([legacy]), revision: 4 })
            .execute();
    });

    it('loads as the four current types, answers data for every block, and saves again unchanged', async () => {
        const [loaded] = (await listDashboards(test.db, userId, 'poe2')).dashboards;
        const blocks = loaded!.panels[0]!.blocks;

        expect(blocks.map((block) => block.type)).toEqual(['price', 'price', 'text', 'text', 'text', 'heading', 'list', 'list', 'list', 'price']);
        expect(blocks.every((block) => BLOCK_TYPES.includes(block.type))).toBe(true);

        const answered = await getDashboardData(test.db, { game: 'poe2', league: 'current', panels: toDataPanels(loaded!.panels) });

        expect(Object.keys(answered.blocks).sort()).toEqual(['c', 'i', 'm', 'p', 's', 't']);
        expect(Object.values(answered.blocks).every((data) => data !== null)).toBe(true);

        const saved = await saveDashboard(test.db, userId, loaded!.id, { revision: 4, name: loaded!.name, panels: loaded!.panels });
        const [reloaded] = (await listDashboards(test.db, userId, 'poe2')).dashboards;
        const stored = await test.db.selectFrom('dashboards').select('panels').where('id', '=', loaded!.id).executeTakeFirstOrThrow();

        expect(saved.revision).toBe(5);
        expect(reloaded!.panels).toEqual(loaded!.panels);
        expect(JSON.stringify(stored.panels)).not.toMatch(/"type":"(item|pair|note|table|movers|screener|chart)"/);
    });
});
