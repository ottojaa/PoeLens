import { createHash } from 'node:crypto';
import type { Game } from '@poelens/shared';
import { sql, type Kysely } from 'kysely';
import type { Database, PriceBackfillStatus } from '../../db/schema.js';
import { gzipBody } from '../store.js';
import { POE_NINJA_SOURCE } from '../sources/poe-ninja/poe2.js';
import { EXCHANGE_HISTORY_SOURCE, type Market } from './feed.js';
import { toMissedHours, toPriceTime } from './hours.js';
import type { BaseItemRow } from './item-ids.js';
import type { HourPrice } from './pricing.js';

/** A failed hour is asked for again this long after it failed. */
const RETRY_FAILED_AFTER = '1 day';

/** One category of one league whose prices for an hour were not collected. */
export interface MissedHour {
    league: string;
    category: string;
    hour: Date;
}

/** An exchange item, and when its own first price was collected in one league (null when it never was). */
export interface LeagueItem {
    id: number;
    name: string;
    category: string;
    firstCollected: Date | null;
}

/** What one hour gave one category in one league. */
export interface HourOutcome {
    league: string;
    category: string;
    status: Exclude<PriceBackfillStatus, 'pending'>;
    priceRows: number;
}

export interface LeagueHourPrices {
    league: string;
    prices: { itemId: number; price: HourPrice }[];
    /** The markets the prices were worked out from, for the archive. */
    markets: Market[];
}

export interface CategoryTotals {
    league: string;
    category: string;
    counts: Partial<Record<PriceBackfillStatus, number>>;
    priceRows: number;
}

interface CollectedCategory {
    league: string;
    category: string;
    first_seen: Date;
    first_collected: Date;
}

/**
 * Each exchange category collected in a current league, with its first response that had prices. Read from the archive,
 * so a category counts as soon as it is collected, wherever the list of categories comes from. The `LIMIT 1` keeps the
 * planner to one lookup per response: as an `EXISTS` it becomes a join that walks the price history from its start.
 */
async function loadCollectedCategories(db: Kysely<Database>, game: Game): Promise<CollectedCategory[]> {
    const { rows } = await sql<CollectedCategory>`
        SELECT l.name AS league, c.category, l.first_seen, f.fetched_at AS first_collected
          FROM leagues l
          JOIN LATERAL (
               SELECT DISTINCT category FROM raw_responses
                WHERE source = ${POE_NINJA_SOURCE} AND game = l.game AND kind = 'exchange' AND league = l.name
          ) c ON true
          JOIN LATERAL (
               SELECT r.fetched_at FROM raw_responses r
                CROSS JOIN LATERAL (SELECT 1 FROM prices p WHERE p.time = r.fetched_at AND p.raw_id = r.id LIMIT 1) priced
                WHERE r.source = ${POE_NINJA_SOURCE} AND r.game = l.game AND r.kind = 'exchange' AND r.league = l.name AND r.category = c.category
                  AND r.parser_version IS NOT NULL
                ORDER BY r.fetched_at
                LIMIT 1
          ) f ON true
         WHERE l.game = ${game} AND l.current`.execute(db);

    return rows;
}

/** Adds every missed hour that is not on the work list yet. Hours already on it keep their status. */
export async function planMissedHours(db: Kysely<Database>, game: Game): Promise<void> {
    for (const row of await loadCollectedCategories(db, game)) {
        const { from, to } = toMissedHours(row.first_seen, row.first_collected);

        if (from >= to) continue;

        await sql`
            INSERT INTO price_backfill_hours (game, league, category, hour)
            SELECT ${game}, ${row.league}, ${row.category}, hour
              FROM generate_series(${from}::timestamptz, ${to}::timestamptz - interval '1 hour', interval '1 hour') AS hour
            ON CONFLICT DO NOTHING`.execute(db);
    }
}

/** The hours to fetch now, oldest first: GGG may remove old files. */
export async function loadDueHours(db: Kysely<Database>, game: Game, now: Date): Promise<MissedHour[]> {
    const { rows } = await sql<MissedHour>`
        SELECT league, category, hour FROM price_backfill_hours
         WHERE game = ${game}
           AND (status = 'pending' OR (status = 'failed' AND updated_at <= ${now}::timestamptz - ${RETRY_FAILED_AFTER}::interval))
         ORDER BY hour, league, category`.execute(db);

    return rows;
}

export async function loadLeagueItems(db: Kysely<Database>, game: Game, league: string, categories: string[]): Promise<LeagueItem[]> {
    const { rows } = await sql<LeagueItem>`
        SELECT i.id, i.name, i.category, f.time AS "firstCollected"
          FROM items i
          LEFT JOIN LATERAL (
               SELECT p.time FROM prices p
                WHERE p.game = i.game AND p.league = ${league} AND p.item_id = i.id AND p.source = ${POE_NINJA_SOURCE}
                ORDER BY p.time
                LIMIT 1
          ) f ON true
         WHERE i.game = ${game} AND i.category = ANY(${categories})
         ORDER BY i.id`.execute(db);

    return rows;
}

/** The item ids of the current game data that have one of these names. */
export async function loadBaseItems(db: Kysely<Database>, game: Game, names: string[]): Promise<BaseItemRow[]> {
    if (!names.length) return [];

    return db
        .selectFrom('game_base_items')
        .innerJoin('game_data_snapshots', 'game_data_snapshots.id', 'game_base_items.snapshot_id')
        .select(['game_base_items.metadata_id', 'game_base_items.name'])
        .where('game_data_snapshots.game', '=', game)
        .where('game_data_snapshots.is_current', '=', true)
        .where('game_base_items.name', 'in', names)
        .orderBy('game_base_items.metadata_id')
        .execute();
}

export interface HourWrite {
    game: Game;
    hour: Date;
    url: string;
    now: Date;
    leagues: LeagueHourPrices[];
    outcomes: HourOutcome[];
}

async function insertLeaguePrices(trx: Kysely<Database>, write: HourWrite, { league, prices, markets }: LeagueHourPrices): Promise<void> {
    const body = Buffer.from(JSON.stringify({ markets }));
    const raw = await trx
        .insertInto('raw_responses')
        .values({
            source: EXCHANGE_HISTORY_SOURCE,
            game: write.game,
            kind: 'exchange-history',
            league,
            category: '',
            url: write.url,
            fetched_at: write.now,
            status: 200,
            etag: null,
            sha256: createHash('sha256').update(body).digest('hex'),
            body: gzipBody(body),
        })
        .returning('id')
        .executeTakeFirstOrThrow();

    await trx
        .insertInto('prices')
        .values(
            prices.map(({ itemId, price }) => ({
                time: toPriceTime(write.hour),
                game: write.game,
                league,
                item_id: itemId,
                source: EXCHANGE_HISTORY_SOURCE,
                divine: price.divine,
                exalted: price.exalted,
                chaos: price.chaos,
                listings: null,
                volume: price.volume,
                low_confidence: price.lowConfidence,
                raw_id: raw.id,
            })),
        )
        .onConflict((conflict) => conflict.doNothing())
        .execute();
}

/** Stores everything one file gave, and how each category's hour went, in one transaction: an hour is done or untouched. */
export async function saveHour(db: Kysely<Database>, write: HourWrite): Promise<void> {
    await db.transaction().execute(async (trx) => {
        for (const league of write.leagues) await insertLeaguePrices(trx, write, league);

        for (const outcome of write.outcomes) {
            await trx
                .updateTable('price_backfill_hours')
                .set({ status: outcome.status, price_rows: outcome.priceRows, updated_at: write.now })
                .where('game', '=', write.game)
                .where('league', '=', outcome.league)
                .where('category', '=', outcome.category)
                .where('hour', '=', write.hour)
                .execute();
        }
    });
}

/** Every category that ever had hours to fill, with how many are in each state. */
export async function loadTotals(db: Kysely<Database>, game: Game): Promise<CategoryTotals[]> {
    const rows = await db
        .selectFrom('price_backfill_hours')
        .select((eb) => ['league', 'category', 'status', eb.fn.countAll<string>().as('hours'), eb.fn.sum<string>('price_rows').as('price_rows')])
        .where('game', '=', game)
        .groupBy(['league', 'category', 'status'])
        .orderBy('league')
        .orderBy('category')
        .execute();
    const totals = new Map<string, CategoryTotals>();

    for (const row of rows) {
        const key = JSON.stringify([row.league, row.category]);
        const total = totals.get(key) ?? { league: row.league, category: row.category, counts: {}, priceRows: 0 };

        totals.set(key, {
            ...total,
            counts: { ...total.counts, [row.status]: Number(row.hours) },
            priceRows: total.priceRows + Number(row.price_rows),
        });
    }

    return [...totals.values()];
}
