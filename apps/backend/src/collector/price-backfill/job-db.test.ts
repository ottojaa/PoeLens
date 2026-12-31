import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { getHistory, getItemRows, getMoversIn, getTable } from '../../services/prices/index.js';
import { FakeExchangeHistory, market, rateMarkets } from '../../testing/fake-exchange-history.js';
import { createTestDatabase, SKIP_DB_TESTS, type TestDatabase } from '../../testing/test-database.js';
import { reparseRaw } from '../reparse-raw.js';
import { createPoeNinjaPoe2Adapter } from '../sources/poe-ninja/poe2.js';
import { gzipBody } from '../store.js';
import { createPgCollectorStore } from '../store-pg.js';
import { EXCHANGE_HISTORY_SOURCE, type Market } from './feed.js';
import { describeBackfill, runPriceBackfill } from './job.js';
import { UNIT_ITEM_IDS } from './pricing.js';

const LEAGUE = 'Fixture League';
const HARDCORE = 'HC Fixture League';
const { divine } = UNIT_ITEM_IDS;
const HIDE = 'Metadata/Items/Currency/FixtureHide';
const CLAW = 'Metadata/Items/Currency/FixtureClaw';
const CLAW_QUEST = 'Metadata/Items/Quest/FixtureClaw';

/** The league appears at 08:20 and Marks is first collected at 14:07, so 09:00 to 13:00 is missing: five points. */
const DAY = '2026-12-20T';
const at = (time: string) => new Date(`${DAY}${time}:00.000Z`);
const LAUNCH = at('08:20');
const FIRST_MARKS = at('14:07');
const NOW = at('14:30');

describe.skipIf(SKIP_DB_TESTS)('the price backfill against TimescaleDB', () => {
    let test: TestDatabase;
    let feed: FakeExchangeHistory;

    beforeAll(async () => {
        test = await createTestDatabase();
    });

    afterAll(async () => {
        await test.close();
    });

    beforeEach(async () => {
        await sql`TRUNCATE prices, item_keys, items, raw_responses, leagues, price_backfill_hours, game_data_snapshots RESTART IDENTITY CASCADE`.execute(
            test.db,
        );
        await addLeague(LEAGUE, LAUNCH);
        await addBaseItems({ [divine]: 'Divine Orb', [HIDE]: 'Amber Hide', [CLAW]: 'Clay Claw', [CLAW_QUEST]: 'Clay Claw' });
        await collect(LEAGUE, 'Currency', at('08:22'), { 'Divine Orb': 1 });
        await collect(LEAGUE, 'Marks', FIRST_MARKS, { 'Amber Hide': 7, 'Clay Claw': 2 });
        feed = new FakeExchangeHistory(() => [...rateMarkets(LEAGUE), market(LEAGUE, HIDE, divine, 2, 12)]);
    });

    async function addLeague(name: string, firstSeen: Date, hardcore = false) {
        await test.db.insertInto('leagues').values({ game: 'poe2', name, hardcore, current: true, first_seen: firstSeen, last_seen: firstSeen }).execute();
    }

    async function addBaseItems(names: Record<string, string>) {
        const { id } = await test.db
            .insertInto('game_data_snapshots')
            .values({ game: 'poe2', patch_version: '9.0', schema_created_at: LAUNCH, tree_version: '9.0', is_current: true, counts: '{}' })
            .returning('id')
            .executeTakeFirstOrThrow();

        await test.db
            .insertInto('game_base_items')
            .values(Object.entries(names).map(([metadata_id, name]) => ({ snapshot_id: id, metadata_id, name })))
            .execute();
    }

    async function itemId(name: string, category: string): Promise<number> {
        const known = await test.db.selectFrom('items').select('id').where('name', '=', name).where('category', '=', category).executeTakeFirst();

        if (known) return known.id;

        return (
            await test.db.insertInto('items').values({ game: 'poe2', name, base_type: null, category, icon: null }).returning('id').executeTakeFirstOrThrow()
        ).id;
    }

    /** One live response with these divine prices (400 exalted and 10 chaos to the divine). No prices: an empty response. */
    async function collect(league: string, category: string, time: Date, prices: Record<string, number>) {
        const raw = await test.db
            .insertInto('raw_responses')
            .values({
                source: 'poe.ninja',
                game: 'poe2',
                kind: 'exchange',
                league,
                category,
                url: 'https://example.test',
                fetched_at: time,
                status: 200,
                etag: null,
                sha256: `${league}${category}${time.getTime()}`,
                body: gzipBody(Buffer.from('not a response')),
                parser_version: 1,
            })
            .returning('id')
            .executeTakeFirstOrThrow();

        for (const [name, value] of Object.entries(prices)) {
            await test.db
                .insertInto('prices')
                .values({
                    time,
                    game: 'poe2',
                    league,
                    item_id: await itemId(name, category),
                    source: 'poe.ninja',
                    divine: value,
                    exalted: value * 400,
                    chaos: value * 10,
                    listings: null,
                    volume: 50,
                    raw_id: raw.id,
                })
                .execute();
        }
    }

    const run = (signal?: AbortSignal, now = NOW) => runPriceBackfill({ db: test.db, game: 'poe2', feed, signal, now: () => now });

    async function backfilled() {
        const rows = await test.db
            .selectFrom('prices')
            .innerJoin('items', 'items.id', 'prices.item_id')
            .select(['items.name', 'prices.league', 'prices.time', 'prices.divine', 'prices.exalted', 'prices.chaos', 'prices.volume'])
            .where('source', '=', EXCHANGE_HISTORY_SOURCE)
            .orderBy('time')
            .orderBy('league')
            .orderBy('items.name')
            .execute();

        return rows.map((row) => ({ ...row, time: row.time.toISOString().slice(11, 16) }));
    }

    async function statuses(category = 'Marks', league = LEAGUE) {
        const rows = await test.db
            .selectFrom('price_backfill_hours')
            .select(['hour', 'status'])
            .where('category', '=', category)
            .where('league', '=', league)
            .orderBy('hour')
            .execute();

        return rows.map((row) => `${row.hour.toISOString().slice(11, 16)} ${row.status}`);
    }

    const collected = () => test.db.selectFrom('prices').selectAll().where('source', '=', 'poe.ninja').orderBy('time').orderBy('item_id').execute();

    it('fills the hours between the league and the first collected price, each stored at the end of its hour', async () => {
        const before = await collected();
        const result = await run();

        expect(result).toMatchObject({ status: 'ran', files: 5, stopped: null, unmapped: [] });
        expect(feed.calls.map((call) => call.slice(11, 16))).toEqual(['08:00', '09:00', '10:00', '11:00', '12:00']);

        const rows = await backfilled();

        expect(rows.map((row) => row.time)).toEqual(['09:00', '10:00', '11:00', '12:00', '13:00']);
        expect(rows[0]).toEqual({ name: 'Amber Hide', league: LEAGUE, time: '09:00', divine: 6, exalted: 2_400, chaos: 60, volume: 12 });
        expect(await collected()).toEqual(before);
    });

    it('leaves a category collected since the league began alone', async () => {
        await run();

        expect(await statuses('Currency')).toEqual([]);
    });

    it('counts a category from its first response with prices, not from an empty one', async () => {
        await collect(LEAGUE, 'Late', at('08:22'), {});
        await collect(LEAGUE, 'Late', at('11:05'), { 'Amber Hide 2': 1 });
        await run();

        expect(await statuses('Late')).toEqual(['08:00 pending', '09:00 pending']);
    });

    it('changes nothing when run again, and asks for nothing', async () => {
        await run();

        const rows = await backfilled();

        feed.calls.length = 0;

        expect(await run()).toEqual({ status: 'idle' });
        expect(feed.calls).toEqual([]);
        expect(await backfilled()).toEqual(rows);
    });

    it('carries on after the last finished hour when it was stopped', async () => {
        const abort = new AbortController();
        const answer = feed.answer;

        feed.answer = (hour) => {
            if (feed.calls.length === 2) abort.abort();

            return answer(hour);
        };

        expect(await run(abort.signal)).toMatchObject({ files: 2, stopped: 'shutting down' });
        expect(await statuses()).toEqual(['08:00 filled', '09:00 filled', '10:00 pending', '11:00 pending', '12:00 pending']);

        feed.calls.length = 0;
        await run();

        expect(feed.calls.map((call) => call.slice(11, 16))).toEqual(['10:00', '11:00', '12:00']);
        expect(await backfilled()).toHaveLength(5);
    });

    it('fetches an hour once for every league and category that misses it', async () => {
        await addLeague(HARDCORE, LAUNCH, true);
        await collect(HARDCORE, 'Marks', at('13:10'), { 'Amber Hide': 9 });
        await collect(LEAGUE, 'Late', at('12:30'), { 'Late Thing': 1 });
        await sql`INSERT INTO game_base_items VALUES (1, 'Metadata/LateThing', 'Late Thing')`.execute(test.db);
        feed.answer = () =>
            [LEAGUE, HARDCORE].flatMap((league) => [
                ...rateMarkets(league),
                market(league, HIDE, divine, 1, league === HARDCORE ? 8 : 6),
                market(league, 'Metadata/LateThing', divine, 1, 3),
            ]);

        await run();

        expect(feed.calls).toHaveLength(5);
        expect((await backfilled()).filter((row) => row.time === '09:00')).toMatchObject([
            { name: 'Amber Hide', league: LEAGUE, divine: 6 },
            { name: 'Late Thing', league: LEAGUE, divine: 3 },
            { name: 'Amber Hide', league: HARDCORE, divine: 8 },
        ]);
        expect(await statuses('Marks', HARDCORE)).toHaveLength(4);
        expect(await statuses('Late')).toHaveLength(3);
    });

    it('never gives an hour a second price: an item with earlier collected prices keeps only those from there on', async () => {
        // The source moved this item here from another category, where it was collected from 10:15.
        const moved = await itemId('Amber Hide', 'Marks');

        await collect(LEAGUE, 'Currency', at('10:15'), { Other: 1 });
        await sql`INSERT INTO prices SELECT ${at('10:15')}::timestamptz, game, league, ${moved}, source, 5, 2000, 50, NULL, 50, false, raw_id
                    FROM prices WHERE time = ${at('10:15')}`.execute(test.db);
        await run();

        expect((await backfilled()).map((row) => row.time)).toEqual(['09:00']);
    });

    it('records hours without a file, without trades and without rates, and goes on', async () => {
        const hide = market(LEAGUE, HIDE, divine, 1, 6);

        feed.answer = (hour) => {
            const answers: Record<number, ReturnType<typeof feed.answer>> = {
                8: { kind: 'missing' },
                9: rateMarkets(LEAGUE),
                10: [hide],
                11: rateMarkets('Another League'),
                12: [...rateMarkets(LEAGUE), hide],
            };

            return answers[hour.getUTCHours()]!;
        };

        const result = await run();

        expect(await statuses()).toEqual(['08:00 missing', '09:00 no_trades', '10:00 no_rates', '11:00 no_trades', '12:00 filled']);
        expect(await backfilled()).toHaveLength(1);
        expect(describeBackfill(result)).toEqual([
            'Price backfill: 5 files read',
            `Price backfill, ${LEAGUE}, Marks: 1 hours filled (1 prices), 3 without trades, 1 without a file, 0 failed, 0 to go`,
        ]);
    });

    it('goes past one bad file and asks for it again a day later', async () => {
        const good = feed.answer;

        feed.answer = (hour) => (hour.getUTCHours() === 9 ? { kind: 'failed', reason: 'File is not JSON', refused: false } : good(hour));

        expect(await run()).toMatchObject({ files: 5, stopped: null });
        expect(await statuses()).toEqual(['08:00 filled', '09:00 failed', '10:00 filled', '11:00 filled', '12:00 filled']);
        expect(await run()).toEqual({ status: 'idle' });

        feed.answer = good;

        expect(await run(undefined, new Date(NOW.getTime() + 25 * 3_600_000))).toMatchObject({ files: 1 });
        expect(await backfilled()).toHaveLength(5);
    });

    it('ends the pass when the source keeps refusing, and after three bad files in a row', async () => {
        feed.answer = () => ({ kind: 'failed', reason: 'Unexpected status: 429', refused: true });

        expect(await run()).toMatchObject({ files: 1, stopped: 'the source refuses requests' });

        feed.answer = () => ({ kind: 'failed', reason: 'File is not JSON', refused: false });

        expect(await run()).toMatchObject({ files: 3, stopped: '3 files in a row failed' });
        expect(await statuses()).toEqual(['08:00 failed', '09:00 failed', '10:00 failed', '11:00 failed', '12:00 pending']);
    });

    describe('matching items', () => {
        const claws = (...ids: string[]): Market[] => [...rateMarkets(LEAGUE), ...ids.map((id) => market(LEAGUE, id, divine, 1, 2))];

        it('takes the id that trades when a quest item shares the name', async () => {
            feed.answer = () => claws(CLAW);

            expect(await run()).toMatchObject({ unmapped: [] });
            expect((await backfilled()).map((row) => row.name)).toEqual(Array(5).fill('Clay Claw'));
        });

        it('leaves out and names an item whose name has two traded ids, or none', async () => {
            await collect(LEAGUE, 'Marks', at('14:25'), { 'Nobody Knows': 1 });
            feed.answer = () => claws(CLAW, CLAW_QUEST);

            const result = await run();

            expect(result).toMatchObject({ unmapped: ['Marks: Clay Claw', 'Marks: Nobody Knows'] });
            expect(describeBackfill(result).at(-1)).toContain('no single item id for the name: Marks: Clay Claw, Marks: Nobody Knows');
            expect(await backfilled()).toEqual([]);
        });

        it('waits, fetching nothing, while the game data has no item ids', async () => {
            await sql`TRUNCATE game_data_snapshots CASCADE`.execute(test.db);

            expect(await run()).toEqual({ status: 'waiting', hours: 5 });
            expect(feed.calls).toEqual([]);
            expect(await statuses()).toHaveLength(5);

            await addBaseItems({ [HIDE]: 'Amber Hide' });

            expect(await run()).toMatchObject({ status: 'ran', files: 5 });
        });
    });

    describe('what readers see', () => {
        const scope = { game: 'poe2', league: LEAGUE, unit: 'divine', includeLowConfidence: true } as const;

        async function current() {
            const id = await itemId('Amber Hide', 'Marks');
            const table = await getTable(test.db, { ...scope, category: 'Marks', sparkline: false });
            const items = await getItemRows(test.db, { ...scope, itemIds: [id], sparkline: false });
            const movers = await getMoversIn(test.db, { ...scope, window: '24h', limit: 10 });
            const strip = ({ change: _change, ...row }: (typeof table.rows)[number]) => row;

            return { table: table.rows.map(strip), items: items.rows.map(strip), movers: movers.risers.length };
        }

        it('keeps the snapshot and the current prices exactly as they were', async () => {
            const before = await current();

            await run();

            expect(await current()).toEqual(before);
            expect(before.items).toMatchObject([{ price: 7, asOf: FIRST_MARKS.toISOString() }]);
        });

        it('stays out of a re-parse of the archive, which only reads poe.ninja responses', async () => {
            await run();

            const rows = await backfilled();
            const result = await reparseRaw(createPoeNinjaPoe2Adapter(), createPgCollectorStore(test.db), {});

            // The two seeded live responses have nothing to parse; the backfilled ones are not even listed.
            expect(result).toMatchObject({ parsed: 0, parseErrors: 2 });
            expect(await backfilled()).toEqual(rows);
        });

        it('gives one point per hour across the seam between backfilled and collected prices', async () => {
            await run();
            await collect(LEAGUE, 'Marks', at('15:06'), { 'Amber Hide': 8 });

            const id = await itemId('Amber Hide', 'Marks');
            const history = await getHistory(test.db, { ...scope, item: id, bucket: 'hour', from: LAUNCH.toISOString(), to: at('16:00').toISOString() });

            expect(history.points.map((point) => [point.time.slice(11, 16), point.price])).toEqual([
                ['09:00', 6],
                ['10:00', 6],
                ['11:00', 6],
                ['12:00', 6],
                ['13:00', 6],
                ['14:00', 7],
                ['15:00', 8],
            ]);
        });

        it('measures the 24h and 7d changes against backfilled prices, and draws them in the sparkline', async () => {
            const launch = new Date(LAUNCH.getTime() - 8 * 86_400_000);

            await sql`UPDATE leagues SET first_seen = ${launch}`.execute(test.db);
            // Two hours a day are left to fill: enough for the changes and the sparkline, where all 197 files take seconds.
            await sql`INSERT INTO price_backfill_hours (game, league, category, hour, status)
                        SELECT 'poe2', ${LEAGUE}, category, hour, 'no_trades'
                        FROM generate_series(date_trunc('hour', ${launch}::timestamptz), ${at('12:00')}::timestamptz, '1 hour') hour,
                             unnest(ARRAY['Currency', 'Marks']) category
                        WHERE extract(hour FROM hour AT TIME ZONE 'UTC') NOT IN (12, 13)`.execute(test.db);
            expect(await run()).toMatchObject({ files: 17, stopped: null });

            const { rows } = await getItemRows(test.db, { ...scope, itemIds: [await itemId('Amber Hide', 'Marks')], sparkline: true });

            // 7 now against 6 then.
            expect(rows[0]?.change).toMatchObject({ h24: 16.67, d7: 16.67 });
            expect(rows[0]?.sparkline).toEqual([6, 6, 6, 6, 6, 6, 7]);
        });
    });

    it('writes into a compressed chunk, which compresses again with every row in place', async () => {
        const launch = new Date(LAUNCH.getTime() - 40 * 86_400_000);
        const old = (hours: number) => new Date(launch.getTime() + hours * 3_600_000);

        await sql`UPDATE leagues SET first_seen = ${launch}`.execute(test.db);
        // Collected neighbours in the same old chunks, Clay Claw's among them: it has its own collected prices from hour 6 on.
        await collect(LEAGUE, 'Marks', old(6), { 'Clay Claw': 2 });
        await collect(LEAGUE, 'Currency', old(3), { 'Divine Orb': 1 });

        const compress = () =>
            sql`SELECT compress_chunk(c, if_not_compressed => true) FROM show_chunks('prices', older_than => ${old(200)}::timestamptz) c`.execute(test.db);
        const compressedChunks = async () =>
            (await sql`SELECT 1 FROM timescaledb_information.chunks WHERE hypertable_name = 'prices' AND is_compressed`.execute(test.db)).rows.length;

        await compress();
        expect(await compressedChunks()).toBeGreaterThan(0);

        const before = await collected();

        feed.answer = () => [...rateMarkets(LEAGUE), market(LEAGUE, HIDE, divine, 2, 12), market(LEAGUE, CLAW, divine, 1, 3)];
        expect(await run()).toMatchObject({ stopped: null });

        const rows = await backfilled();

        expect(rows.filter((row) => row.name === 'Clay Claw')).toHaveLength(5);
        expect(await collected()).toEqual(before);

        await compress();
        expect(await backfilled()).toEqual(rows);
        expect(await run()).toEqual({ status: 'idle' });
    });
});
