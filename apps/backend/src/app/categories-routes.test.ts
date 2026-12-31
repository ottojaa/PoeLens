import { BUILT_IN_CATEGORIES, CategoriesResponseSchema, TableResponseSchema, type Category, type Panel } from '@poelens/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { discoverCategories } from '../collector/discovery/discover-categories.js';
import { TRADE_STATIC_URL } from '../collector/discovery/trade-groups.js';
import { runCycle } from '../collector/runtime.js';
import { createPoeNinjaPoe2Adapter } from '../collector/sources/poe-ninja/poe2.js';
import { createPgCollectorStore } from '../collector/store-pg.js';
import { addCategories, loadCategories, syncBuiltInCategories } from '../services/categories/index.js';
import { getDashboardData } from '../services/dashboards/index.js';
import { assertPanelsKnown } from '../services/dashboards/validation.js';
import { bearer, seedUser, signIn } from '../testing/auth-helpers.js';
import { buildTestApp } from '../testing/build-app.js';
import { FakeNinja, tradeStatic } from '../testing/fake-ninja.js';
import { createTestDatabase, SKIP_DB_TESTS, type TestDatabase } from '../testing/test-database.js';

const ECHOES: Category = { id: 'Echoes', label: 'Echoes & Omens', endpoint: 'exchange', group: 'economy' };

describe.skipIf(SKIP_DB_TESTS)('a category discovered at run time', () => {
    let test: TestDatabase;
    let server: Awaited<ReturnType<typeof buildTestApp>>;
    let accessToken: string;
    const ninja = new FakeNinja();
    const start = Date.now();

    /** One cycle of a freshly started collector: only the database carries over from one to the next. */
    function cycle(hours: number) {
        const adapter = createPoeNinjaPoe2Adapter({ leagues: ['Forbidden Rites'] });
        const store = createPgCollectorStore(test.db);
        const now = () => new Date(start + hours * 60 * 60_000);
        const log = { info: () => undefined, warn: () => undefined };

        ninja.calls = [];

        return runCycle({
            adapter,
            store,
            fetcher: ninja,
            now,
            discoverCategories: (leagues) => discoverCategories({ adapter, store, fetcher: ninja, log, now }, leagues),
        });
    }

    async function get(url: string) {
        const res = await server.inject({ method: 'GET', url, headers: bearer(accessToken) });

        return { status: res.statusCode, body: res.json() };
    }

    async function served(): Promise<Category[]> {
        return CategoriesResponseSchema.parse((await get('/prices/categories?game=poe2')).body).categories;
    }

    const asksGgg = () => ninja.calls.some((call) => call.url === TRADE_STATIC_URL);

    beforeAll(async () => {
        test = await createTestDatabase();
        process.env.DATABASE_URL = test.url;
        server = await buildTestApp();
        await seedUser(test.db, { email: 'reader@example.com' });
        accessToken = (await signIn(server, 'reader@example.com')).accessToken;
        ninja.tradeStatic = tradeStatic([{ id: 'Currency' }, { id: 'Echoes', label: ECHOES.label }, { id: 'Waystones' }]);
        ninja.unlisted = new Set(['Echoes', 'Waystones']);
    });

    afterAll(async () => {
        await server.close();
        await test.close();
    });

    it('serves the built-in list, in its order, before anything is discovered', async () => {
        expect(await served()).toEqual(BUILT_IN_CATEGORIES.poe2);
        expect(CategoriesResponseSchema.parse((await get('/prices/categories?game=poe1')).body).categories).toEqual([]);
    });

    it('does not add a group poe.ninja has nothing for, nor ask again the same day after a restart', async () => {
        expect((await cycle(0)).status).toBe('success');
        expect(asksGgg()).toBe(true);

        expect((await cycle(1)).status).toBe('success');
        expect(asksGgg()).toBe(false);
        expect(await served()).toEqual(BUILT_IN_CATEGORIES.poe2);
    });

    it('is stored, collected and served from the day poe.ninja lists it', async () => {
        ninja.unlisted.delete('Echoes');

        expect((await cycle(25)).status).toBe('success');
        expect(await served()).toEqual([...BUILT_IN_CATEGORIES.poe2, ECHOES]);

        const table = TableResponseSchema.parse((await get('/prices/table?game=poe2&category=Echoes')).body);

        expect(table.rows).toHaveLength(11);
        expect(table.rows.every((row) => row.item.category === 'Echoes')).toBe(true);

        await cycle(26);

        expect(ninja.calls.filter((call) => call.url.endsWith('type=Echoes'))).toHaveLength(1);
    });

    it('works in a List block, where an unknown category is still refused', async () => {
        const block = {
            id: 'b1',
            v: 1 as const,
            type: 'list' as const,
            scope: { categories: ['Echoes'] },
            rank: 'price' as const,
            window: '24h' as const,
            limit: 3,
            minListings: 0,
            minValue: 0,
            minValueUnit: 'divine' as const,
            minChangePct: 0,
        };
        const withScope = (id: string): Pick<Panel, 'blocks'>[] => [{ blocks: [{ ...block, scope: { categories: [id] } }] }];

        await expect(assertPanelsKnown(test.db, 'poe2', withScope('Echoes'))).resolves.toBeUndefined();
        await expect(assertPanelsKnown(test.db, 'poe2', withScope('Nope'))).rejects.toThrow('Unknown categories for this game');

        const data = await getDashboardData(test.db, { game: 'poe2', league: 'current', panels: [{ unit: null, blocks: [block] }] });

        expect(data.blocks['b1']).toMatchObject({ type: 'list', rows: [{}, {}, {}] });
    });

    it('survives the next deploy, which writes the built-in values again', async () => {
        const seen = await test.db.selectFrom('categories').select(['id', 'first_seen']).orderBy('id').execute();

        await test.db.updateTable('categories').set({ label: 'Old label', position: 99 }).where('id', '=', 'Currency').execute();
        await syncBuiltInCategories(test.db);
        await syncBuiltInCategories(test.db);

        expect(await loadCategories(test.db, 'poe2')).toEqual([...BUILT_IN_CATEGORIES.poe2, ECHOES]);
        expect(await test.db.selectFrom('categories').select(['id', 'first_seen']).orderBy('id').execute()).toEqual(seen);
    });

    it('is added once, and a tracked category is never changed by discovery', async () => {
        await addCategories(
            test.db,
            'poe2',
            [
                { ...ECHOES, label: 'Other' },
                { ...ECHOES, id: 'Currency', label: 'Other' },
            ],
            new Date(),
        );

        expect(await loadCategories(test.db, 'poe2')).toEqual([...BUILT_IN_CATEGORIES.poe2, ECHOES]);
    });
});
