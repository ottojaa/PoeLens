import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getTable } from '../../services/prices/index.js';
import { FakeNinja, tradeImage, tradeStatic } from '../../testing/fake-ninja.js';
import { createTestDatabase, SKIP_DB_TESTS, type TestDatabase } from '../../testing/test-database.js';
import { runCycle } from '../runtime.js';
import { createPoeNinjaPoe2Adapter } from '../sources/poe-ninja/poe2.js';
import { createPgCollectorStore } from '../store-pg.js';
import { discoverCategories, DISCOVERY_SOURCE } from './discover-categories.js';
import { TRADE_STATIC_URL } from './trade-groups.js';

const START = Date.UTC(2026, 11, 31, 12);
const LEAGUE = 'Forbidden Rites';
const CURRENCY_URL = 'https://poe.ninja/poe2/api/economy/exchange/current/overview?league=Forbidden+Rites&type=Currency';
const NINJA = 'https://assets.poe.ninja/poe2/items/a.webp';
const GGG = 'https://web.poecdn.com';
const OWN_PICTURE = '/gen/image/made-up/from-poe-ninja.png';

/** Currency as poe.ninja lists it: one item GGG has a picture of, one it has none of, one whose picture GGG already hosts. */
const ITEMS = [
    { id: 'echo', name: 'Loud Echo', image: NINJA },
    { id: 'gem', name: "Maker's Gem", image: NINJA },
    { id: 'hosted', name: 'Hosted Echo', image: OWN_PICTURE },
];

function currency(items: typeof ITEMS, price = 1): { body: Buffer } {
    const core = { primary: 'divine', rates: { exalted: 400, chaos: 13 }, items: [] };
    const lines = items.map(({ id }) => ({ id, primaryValue: price, volumePrimaryValue: 100 }));

    return { body: Buffer.from(JSON.stringify({ core, lines, items })) };
}

describe.skipIf(SKIP_DB_TESTS)('item pictures', () => {
    let test: TestDatabase;
    let ninja: FakeNinja;

    beforeEach(async () => {
        test = await createTestDatabase();
        ninja = new FakeNinja();
        ninja.tradeStatic = tradeStatic([{ id: 'Currency', items: ['LOUD ECHO', 'Hosted Echo', 'Late Echo'] }]);
        ninja.overrides.set(CURRENCY_URL, currency(ITEMS));
    });

    afterEach(async () => {
        await test.close();
    });

    async function cycle(hours = 0): Promise<void> {
        const adapter = createPoeNinjaPoe2Adapter({ leagues: [LEAGUE] });
        const store = createPgCollectorStore(test.db);
        const now = () => new Date(START + hours * 3_600_000);
        const log = { info: () => undefined, warn: () => undefined };

        ninja.calls = [];

        const summary = await runCycle({
            adapter,
            store,
            fetcher: ninja,
            now,
            discoverCategories: (leagues) => discoverCategories({ adapter, store, fetcher: ninja, log, now }, leagues),
        });

        expect(summary.status).toBe('success');
    }

    async function icons(): Promise<Record<string, string | null>> {
        const rows = await test.db
            .selectFrom('item_keys')
            .innerJoin('items', 'items.id', 'item_keys.item_id')
            .select(['item_keys.external_key', 'items.icon'])
            .where('item_keys.external_key', 'in', ['exchange:echo', 'exchange:gem', 'exchange:hosted', 'exchange:late'])
            .execute();

        return Object.fromEntries(rows.map((row) => [row.external_key.replace('exchange:', ''), row.icon]));
    }

    const readsTradeData = () => ninja.calls.some((call) => call.url === TRADE_STATIC_URL);

    const EXPECTED = { echo: GGG + tradeImage('loud-echo'), gem: null, hosted: GGG + OWN_PICTURE };

    it("gives an item GGG's picture by name, none when GGG has none, and keeps one GGG already hosts", async () => {
        await cycle();

        expect(await icons()).toEqual(EXPECTED);

        const table = await getTable(test.db, {
            game: 'poe2',
            league: LEAGUE,
            category: 'Currency',
            unit: 'auto',
            includeLowConfidence: false,
            sparkline: false,
        });

        expect(Object.fromEntries(table.rows.map((row) => [row.item.name, row.item.icon]))).toEqual({
            'Loud Echo': EXPECTED.echo,
            "Maker's Gem": null,
            'Hosted Echo': EXPECTED.hosted,
        });
    });

    it('keeps them through later price cycles and a trade read that fails', async () => {
        await cycle();
        ninja.overrides.set(CURRENCY_URL, currency(ITEMS, 2));
        await cycle(0.25);

        expect(await icons()).toEqual(EXPECTED);

        ninja.overrides.set(TRADE_STATIC_URL, { status: 500 });
        // poe.ninja stops giving the picture GGG hosts, and GGG's list has none for the name: the stored one stays.
        ninja.overrides.set(CURRENCY_URL, currency([...ITEMS.slice(0, 2), { ...ITEMS[2]!, name: 'Renamed Echo', image: NINJA }], 3));
        await cycle(24);

        expect(readsTradeData()).toBe(true);
        expect(await icons()).toEqual(EXPECTED);
    });

    it('gives an item first seen between two trade reads its picture at once', async () => {
        await cycle();
        ninja.overrides.set(CURRENCY_URL, currency([...ITEMS, { id: 'late', name: 'Late Echo', image: NINJA }]));
        await cycle(0.25);

        expect(readsTradeData()).toBe(false);
        expect(await icons()).toEqual({ ...EXPECTED, late: GGG + tradeImage('late-echo') });
    });

    it('repairs stored items whose prices do not change, in the first cycle even if discovery ran an hour ago', async () => {
        const store = createPgCollectorStore(test.db);

        ninja.tradeStatic = tradeStatic([]);
        await cycle();
        // What a release that stored poe.ninja's addresses left behind.
        await test.db.updateTable('items').set({ icon: NINJA }).where('name', 'in', ['Loud Echo', "Maker's Gem"]).execute();
        expect(await store.findLastRunStart(DISCOVERY_SOURCE, 'poe2')).toEqual(new Date(START));

        ninja.tradeStatic = tradeStatic([{ id: 'Currency', items: ['Loud Echo'] }]);
        await cycle(1);

        expect(await icons()).toEqual(EXPECTED);

        await cycle(2);

        expect(readsTradeData()).toBe(false);
    });
});
