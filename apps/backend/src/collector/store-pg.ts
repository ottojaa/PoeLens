import type { Game } from '@poelens/shared';
import { sql, type Kysely, type Transaction } from 'kysely';
import type { Database } from '../db/schema.js';
import { addCategories, loadCategories } from '../services/categories/index.js';
import { IMAGE_HOST, toImageUrl } from './images.js';
import type { CollectorStore, ItemPicture, LatestRaw, RawFilter, RawRecord, RunSummary } from './store.js';
import type { EntryFact, ItemFact, LeagueFact, LeagueRecord, ParsedFacts, RequestKey } from './types.js';

/** Postgres allows 65,535 bind parameters per statement; a price row binds 12, an item 6. */
const INSERT_CHUNK = 1_000;

function chunk<T>(rows: T[]): T[][] {
    const chunks: T[][] = [];

    for (let index = 0; index < rows.length; index += INSERT_CHUNK) chunks.push(rows.slice(index, index + INSERT_CHUNK));

    return chunks;
}

type Executor = Kysely<Database> | Transaction<Database>;

/** True when a leagues response newer than `seenAt` has already been applied, so this one is a replay of an older body. */
async function hasNewerLeagues(trx: Executor, game: Game, seenAt: Date): Promise<boolean> {
    const row = await trx
        .selectFrom('leagues')
        .select((eb) => eb.fn.max('last_seen').as('newest'))
        .where('game', '=', game)
        .executeTakeFirst();

    return row?.newest != null && row.newest > seenAt;
}

/**
 * Stores the leagues a response lists and moves `current` to the ones it names. Leagues missing from the list keep their
 * row. A response older than one already applied (a reparse over a time range) only adds leagues it introduces, never
 * moving `current` or `last_seen` backwards: the newest body answers 304 from then on and would not be applied again.
 */
async function upsertLeagues(trx: Executor, game: Game, leagues: LeagueFact[], seenAt: Date): Promise<void> {
    if (!leagues.length) return;

    if (await hasNewerLeagues(trx, game, seenAt)) {
        await trx
            .insertInto('leagues')
            .values(leagues.map((league) => ({ game, name: league.name, hardcore: league.hardcore, current: false, first_seen: seenAt, last_seen: seenAt })))
            .onConflict((conflict) => conflict.columns(['game', 'name']).doNothing())
            .execute();

        return;
    }

    const currentNames = leagues.filter((league) => league.current).map((league) => league.name);

    // The unique index allows one current league per (game, hardcore): release the old one before the new one is set.
    await trx
        .updateTable('leagues')
        .set({ current: false })
        .where('game', '=', game)
        .$if(currentNames.length > 0, (query) => query.where('name', 'not in', currentNames))
        .where('current', '=', true)
        .execute();

    await trx
        .insertInto('leagues')
        .values(
            leagues.map((league) => ({ game, name: league.name, hardcore: league.hardcore, current: league.current, first_seen: seenAt, last_seen: seenAt })),
        )
        .onConflict((conflict) =>
            conflict.columns(['game', 'name']).doUpdateSet((eb) => ({
                hardcore: eb.ref('excluded.hardcore'),
                current: eb.ref('excluded.current'),
                last_seen: eb.ref('excluded.last_seen'),
            })),
        )
        .execute();
}

/** The saved pictures of these items, by lower-cased name. */
async function loadPictures(trx: Executor, game: Game, entries: EntryFact[]): Promise<Map<string, string>> {
    const names = entries.map((entry) => entry.item.name.toLowerCase());
    const rows = await trx.selectFrom('item_pictures').select(['name', 'url']).where('game', '=', game).where('name', 'in', names).execute();

    return new Map(rows.map((row) => [row.name, row.url]));
}

async function savePictures(trx: Executor, game: Game, pictures: readonly ItemPicture[]): Promise<void> {
    // One row per name: a statement may not write the same row twice.
    const urls = new Map(pictures.map(({ name, url }) => [name.toLowerCase(), url]));

    for (const group of chunk([...urls])) {
        await trx
            .insertInto('item_pictures')
            .values(group.map(([name, url]) => ({ game, name, url })))
            .onConflict((conflict) => conflict.columns(['game', 'name']).doUpdateSet((eb) => ({ url: eb.ref('excluded.url') })))
            .execute();
    }

    // A price cycle only rewrites the items of a response that changed, so the items already stored are filled in here.
    await sql`
        UPDATE items
        SET icon = wanted.url
        FROM (
            SELECT i.id, p.url
            FROM items i
            LEFT JOIN item_pictures p ON p.game = i.game AND p.name = lower(i.name)
            WHERE i.game = ${game} AND (i.icon IS NULL OR NOT starts_with(i.icon, ${IMAGE_HOST + '/'}))
        ) wanted
        WHERE items.id = wanted.id AND items.icon IS DISTINCT FROM wanted.url
    `.execute(trx);
}

/** Resolves each entry's item id through `item_keys`, creating items and keys that are new and refreshing changed names. */
async function resolveItems(trx: Executor, source: string, game: Game, entries: EntryFact[]): Promise<Map<string, number>> {
    const keys = entries.map((entry) => entry.item.key);
    const known = await trx
        .selectFrom('item_keys')
        .innerJoin('items', 'items.id', 'item_keys.item_id')
        .select(['item_keys.external_key', 'items.id', 'items.name', 'items.base_type', 'items.category', 'items.icon'])
        .where('item_keys.source', '=', source)
        .where('item_keys.game', '=', game)
        .where('item_keys.external_key', 'in', keys)
        .execute();
    const ids = new Map(known.map((row) => [row.external_key, row.id]));
    const current = new Map(known.map((row) => [row.external_key, row]));
    const pictures = await loadPictures(trx, game, entries);
    const toIcon = (item: ItemFact) => item.icon ?? pictures.get(item.name.toLowerCase()) ?? null;

    for (const { item } of entries) {
        const row = current.get(item.key);

        if (!row) continue;

        // A picture the item already has outlives a response without one.
        const icon = toIcon(item) ?? toImageUrl(row.icon);
        const unchanged = row.name === item.name && row.base_type === item.baseType && row.category === item.category && row.icon === icon;

        if (unchanged) continue;

        await trx.updateTable('items').set({ name: item.name, base_type: item.baseType, category: item.category, icon }).where('id', '=', row.id).execute();
    }

    const created = entries.filter((entry) => !ids.has(entry.item.key));

    for (const group of chunk(created)) {
        const inserted = await trx
            .insertInto('items')
            .values(group.map(({ item }) => ({ game, name: item.name, base_type: item.baseType, category: item.category, icon: toIcon(item) })))
            .returning('id')
            .execute();

        if (inserted.length !== group.length) throw new Error('Item insert returned an unexpected row count: ' + inserted.length);

        const keyRows = group.map((entry, index) => ({ source, game, external_key: entry.item.key, item_id: inserted[index]!.id }));

        await trx.insertInto('item_keys').values(keyRows).execute();

        for (const row of keyRows) ids.set(row.external_key, row.item_id);
    }

    return ids;
}

async function upsertPrices(trx: Executor, raw: RawRecord, entries: EntryFact[], ids: Map<string, number>): Promise<void> {
    const rows = entries.map(({ item, price }) => ({
        time: raw.fetchedAt,
        game: raw.game,
        league: raw.league,
        item_id: ids.get(item.key)!,
        source: raw.source,
        divine: price.divine,
        exalted: price.exalted,
        chaos: price.chaos,
        listings: price.listings,
        volume: price.volume,
        low_confidence: price.lowConfidence,
        raw_id: raw.id,
    }));

    for (const group of chunk(rows)) {
        await trx
            .insertInto('prices')
            .values(group)
            .onConflict((conflict) =>
                conflict.columns(['game', 'league', 'item_id', 'source', 'time']).doUpdateSet((eb) => ({
                    divine: eb.ref('excluded.divine'),
                    exalted: eb.ref('excluded.exalted'),
                    chaos: eb.ref('excluded.chaos'),
                    listings: eb.ref('excluded.listings'),
                    volume: eb.ref('excluded.volume'),
                    low_confidence: eb.ref('excluded.low_confidence'),
                    raw_id: eb.ref('excluded.raw_id'),
                })),
            )
            .execute();
    }
}

function toRawRecord(row: {
    id: number;
    source: string;
    game: string;
    kind: string;
    league: string;
    category: string;
    fetched_at: Date;
    body: Buffer;
}): RawRecord {
    return {
        id: row.id,
        source: row.source,
        game: row.game as Game,
        kind: row.kind,
        league: row.league,
        category: row.category,
        fetchedAt: row.fetched_at,
        body: row.body,
    };
}

export function createPgCollectorStore(db: Kysely<Database>): CollectorStore {
    return {
        async startRun(source, game, startedAt) {
            const row = await db
                .insertInto('collector_runs')
                .values({ source, game, started_at: startedAt, status: 'running' })
                .returning('id')
                .executeTakeFirstOrThrow();

            return row.id;
        },

        async finishRun(id, finishedAt, summary: RunSummary) {
            await db
                .updateTable('collector_runs')
                .set({
                    finished_at: finishedAt,
                    status: summary.status,
                    error: summary.error,
                    requests: summary.requests,
                    unchanged: summary.unchanged,
                    stored: summary.stored,
                    price_rows: summary.priceRows,
                    parse_errors: summary.parseErrors,
                    fetch_errors: summary.fetchErrors,
                })
                .where('id', '=', id)
                .execute();
        },

        async findLastRunStart(source, game) {
            const row = await db
                .selectFrom('collector_runs')
                .select('started_at')
                .where('source', '=', source)
                .where('game', '=', game)
                .orderBy('started_at', 'desc')
                .limit(1)
                .executeTakeFirst();

            return row?.started_at ?? null;
        },

        async abandonStaleRuns(finishedAt) {
            const result = await db
                .updateTable('collector_runs')
                .set({ status: 'abandoned', finished_at: finishedAt, error: 'Process stopped during the cycle' })
                .where('status', '=', 'running')
                .executeTakeFirst();

            return Number(result.numUpdatedRows);
        },

        async loadLeagues(game): Promise<LeagueRecord[]> {
            return db.selectFrom('leagues').select(['name', 'hardcore', 'current']).where('game', '=', game).orderBy('name').execute();
        },

        loadCategories: (game) => loadCategories(db, game),

        addCategories: (game, categories, firstSeen) => addCategories(db, game, categories, firstSeen),

        async hasAnyItem(game, names) {
            const row = await db.selectFrom('items').select('id').where('game', '=', game).where('name', 'in', names).limit(1).executeTakeFirst();

            return row !== undefined;
        },

        async hasPictures(game) {
            const row = await db.selectFrom('item_pictures').select('name').where('game', '=', game).limit(1).executeTakeFirst();

            return row !== undefined;
        },

        savePictures: (game, pictures) => db.transaction().execute((trx) => savePictures(trx, game, pictures)),

        async findLatestRaw(source, game, key: RequestKey): Promise<LatestRaw | null> {
            const row = await db
                .selectFrom('raw_responses')
                .select(['id', 'etag', 'sha256'])
                .where('source', '=', source)
                .where('game', '=', game)
                .where('kind', '=', key.kind)
                .where('league', '=', key.league)
                .where('category', '=', key.category)
                // A row the write failed on (neither parsed nor rejected) is not a stored snapshot: its ETag must not hide a body never written.
                .where((eb) => eb.or([eb('parser_version', 'is not', null), eb('parse_error', 'is not', null)]))
                .orderBy('fetched_at', 'desc')
                .orderBy('id', 'desc')
                .limit(1)
                .executeTakeFirst();

            return row ?? null;
        },

        async insertRaw(raw) {
            const row = await db
                .insertInto('raw_responses')
                .values({
                    source: raw.source,
                    game: raw.game,
                    kind: raw.kind,
                    league: raw.league,
                    category: raw.category,
                    url: raw.url,
                    fetched_at: raw.fetchedAt,
                    status: raw.status,
                    etag: raw.etag,
                    sha256: raw.sha256,
                    body: raw.body,
                })
                .returning('id')
                .executeTakeFirstOrThrow();

            return row.id;
        },

        async updateEtag(id, etag) {
            await db.updateTable('raw_responses').set({ etag }).where('id', '=', id).execute();
        },

        async markParseError(id, message) {
            await db.updateTable('raw_responses').set({ parse_error: message }).where('id', '=', id).execute();
        },

        async applyFacts(raw, facts: ParsedFacts, parserVersion) {
            return db.transaction().execute(async (trx) => {
                await upsertLeagues(trx, raw.game, facts.leagues, raw.fetchedAt);

                if (facts.entries.length) {
                    const ids = await resolveItems(trx, raw.source, raw.game, facts.entries);

                    await upsertPrices(trx, raw, facts.entries, ids);
                }

                await trx.updateTable('raw_responses').set({ parser_version: parserVersion, parse_error: null }).where('id', '=', raw.id).execute();

                return facts.entries.length;
            });
        },

        async listRawIds(filter: RawFilter) {
            const rows = await db
                .selectFrom('raw_responses')
                .select('id')
                .where('source', '=', filter.source)
                .where('game', '=', filter.game)
                .$if(filter.kind !== undefined, (query) => query.where('kind', '=', filter.kind!))
                .$if(filter.category !== undefined, (query) => query.where('category', '=', filter.category!))
                .$if(filter.league !== undefined, (query) => query.where('league', '=', filter.league!))
                .$if(filter.from !== undefined, (query) => query.where('fetched_at', '>=', filter.from!))
                .$if(filter.to !== undefined, (query) => query.where('fetched_at', '<', filter.to!))
                .orderBy('fetched_at')
                .orderBy('id')
                .execute();

            return rows.map((row) => row.id);
        },

        async loadRaw(id) {
            const row = await db
                .selectFrom('raw_responses')
                .select(['id', 'source', 'game', 'kind', 'league', 'category', 'fetched_at', 'body'])
                .where('id', '=', id)
                .executeTakeFirstOrThrow();

            return toRawRecord(row);
        },
    };
}
