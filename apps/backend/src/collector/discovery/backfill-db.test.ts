import { sql } from 'kysely';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { getHistory } from '../../services/prices/index.js';
import { FakeExchangeHistory, market, rateMarkets } from '../../testing/fake-exchange-history.js';
import { FakeNinja, tradeStatic } from '../../testing/fake-ninja.js';
import { createTestDatabase, SKIP_DB_TESTS, type TestDatabase } from '../../testing/test-database.js';
import { COLLECTOR_LOCK_KEY, GAME_DATA_LOCK_KEY, PRICE_BACKFILL_LOCK_KEY, withCollectorLock } from '../lock.js';
import { EXCHANGE_HISTORY_SOURCE } from '../price-backfill/feed.js';
import { runPriceBackfill } from '../price-backfill/job.js';
import { UNIT_ITEM_IDS } from '../price-backfill/pricing.js';
import { runCycle } from '../runtime.js';
import { createPoeNinjaPoe2Adapter } from '../sources/poe-ninja/poe2.js';
import { createPgCollectorStore } from '../store-pg.js';
import { discoverCategories } from './discover-categories.js';
import { TRADE_STATIC_URL } from './trade-groups.js';

const LEAGUE = 'Forbidden Rites';
const MIRROR = 'Metadata/Items/Currency/FixtureMirror';

/** The league appears at 08:20 on the first day; the new category is first collected 24 hours later. */
const LAUNCH = new Date('2026-12-20T08:20:00.000Z');
const NEXT_DAY = new Date('2026-12-21T08:20:00.000Z');

/** Every hour's closing price from 09:00 to 07:00: the hour from 08:00 has the first collected price. */
const FILLED_TIMES = Array.from({ length: 23 }, (_, index) => new Date(Date.parse('2026-12-20T09:00:00.000Z') + index * 3_600_000));

describe.skipIf(SKIP_DB_TESTS)('a discovered category and the price backfill', () => {
    let test: TestDatabase;
    let ninja: FakeNinja;
    let feed: FakeExchangeHistory;
    /** One connection per job, as in production, so that a lock one of them holds is held against the others. */
    let pools: Pool[];

    beforeAll(async () => {
        test = await createTestDatabase();
        pools = [0, 1, 2].map(() => new Pool({ connectionString: test.url, max: 1 }));
        pools.forEach((pool) => pool.on('error', () => undefined));
    });

    afterAll(async () => {
        await Promise.all(pools.map((pool) => pool.end()));
        await test.close();
    });

    beforeEach(async () => {
        await sql`TRUNCATE prices, item_keys, items, raw_responses, collector_runs, leagues, price_backfill_hours, game_data_snapshots
                    RESTART IDENTITY CASCADE`.execute(test.db);
        await sql`DELETE FROM categories WHERE position IS NULL`.execute(test.db);
        await sql`WITH snapshot AS (
                      INSERT INTO game_data_snapshots (game, patch_version, schema_created_at, tree_version, is_current, counts)
                      VALUES ('poe2', '9.0', ${LAUNCH}, '9.0', true, '{}') RETURNING id)
                  INSERT INTO game_base_items SELECT id, ${MIRROR}, 'Mirror of Kalandra' FROM snapshot`.execute(test.db);
        ninja = new FakeNinja();
        ninja.tradeStatic = tradeStatic([{ id: 'Echoes' }]);
        ninja.unlisted.add('Echoes');
        feed = new FakeExchangeHistory(() => [...rateMarkets(LEAGUE), market(LEAGUE, MIRROR, UNIT_ITEM_IDS.divine, 1, 5_000)]);
    });

    /** What the scheduler runs: a price cycle with discovery, under the collector's lock. */
    function cycle(time: Date) {
        const adapter = createPoeNinjaPoe2Adapter({ leagues: [LEAGUE] });
        const store = createPgCollectorStore(test.db);
        const now = () => time;
        const log = { info: () => undefined, warn: () => undefined };

        return withCollectorLock(
            pools[0]!,
            () =>
                runCycle({
                    adapter,
                    store,
                    fetcher: ninja,
                    now,
                    discoverCategories: (leagues) => discoverCategories({ adapter, store, fetcher: ninja, log, now }, leagues),
                }),
            COLLECTOR_LOCK_KEY,
        );
    }

    const backfill = () =>
        withCollectorLock(pools[1]!, () => runPriceBackfill({ db: test.db, game: 'poe2', feed, now: () => NEXT_DAY }), PRICE_BACKFILL_LOCK_KEY);

    it('gets the hours before it was discovered filled in, and no other category does', async () => {
        await cycle(LAUNCH);
        expect(await backfill()).toEqual({ ran: true, value: { status: 'idle' } });

        ninja.unlisted.clear();
        await cycle(NEXT_DAY);
        expect(await backfill()).toMatchObject({ ran: true, value: { status: 'ran', stopped: null } });

        const hours = await test.db.selectFrom('price_backfill_hours').select(['category', 'status']).distinct().execute();
        const mirror = await test.db
            .selectFrom('items')
            .select('id')
            .where('category', '=', 'Echoes')
            .where('name', '=', 'Mirror of Kalandra')
            .executeTakeFirstOrThrow();
        const filled = await test.db
            .selectFrom('prices')
            .select(['time', 'item_id', 'divine'])
            .where('source', '=', EXCHANGE_HISTORY_SOURCE)
            .orderBy('time')
            .execute();

        expect(hours).toEqual([{ category: 'Echoes', status: 'filled' }]);
        expect(filled).toEqual(FILLED_TIMES.map((time) => ({ time, item_id: mirror.id, divine: 5_000 })));

        const history = await getHistory(test.db, {
            game: 'poe2',
            league: LEAGUE,
            unit: 'divine',
            item: mirror.id,
            bucket: 'hour',
            from: LAUNCH.toISOString(),
            to: new Date(NEXT_DAY.getTime() + 3_600_000).toISOString(),
            includeLowConfidence: true,
        });

        // The filled hours, then the price collected at 08:20.
        expect(history.points).toHaveLength(24);
        expect(history.points.at(-1)?.price).not.toBe(5_000);
        expect(await backfill()).toEqual({ ran: true, value: { status: 'idle' } });
    });

    it('never waits for a backfill or a game-data load in progress, nor do they for it', async () => {
        await cycle(LAUNCH);
        ninja.unlisted.clear();
        await cycle(NEXT_DAY);

        // A price cycle with discovery, start to finish, while a pass is waiting for its first file and game data loads.
        const whileOthersRun: unknown[] = [];
        const fetchHour = feed.fetchHour.bind(feed);

        feed.fetchHour = async (hour, signal) => {
            if (!whileOthersRun.length) {
                const load = () => cycle(new Date(NEXT_DAY.getTime() + 24 * 3_600_000));

                whileOthersRun.push(await withCollectorLock(pools[2]!, load, GAME_DATA_LOCK_KEY));
            }

            return fetchHour(hour, signal);
        };

        ninja.tradeStatic = tradeStatic([{ id: 'Sigils' }]);

        expect(await backfill()).toMatchObject({ ran: true, value: { status: 'ran', files: FILLED_TIMES.length, stopped: null } });
        expect(whileOthersRun).toMatchObject([{ ran: true, value: { ran: true, value: { status: 'success' } } }]);
        expect(await createPgCollectorStore(test.db).loadCategories('poe2')).toContainEqual(expect.objectContaining({ id: 'Sigils' }));

        // A whole backfill pass, and the game-data lock, while discovery waits for GGG in the middle of a cycle.
        const whileDiscovering: unknown[] = [];
        const get = ninja.get.bind(ninja);

        ninja.get = async (url, etag) => {
            if (url === TRADE_STATIC_URL) whileDiscovering.push(await backfill(), await withCollectorLock(pools[2]!, async () => 'loaded', GAME_DATA_LOCK_KEY));

            return get(url, etag);
        };

        expect(await cycle(new Date(NEXT_DAY.getTime() + 48 * 3_600_000))).toMatchObject({ ran: true, value: { status: 'success' } });
        expect(whileDiscovering).toMatchObject([
            { ran: true, value: { status: 'ran', stopped: null } },
            { ran: true, value: 'loaded' },
        ]);
    });
});
