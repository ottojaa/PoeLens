import type { Game } from '@poelens/shared';
import type { Kysely } from 'kysely';
import type { Database } from '../../db/schema.js';
import type { ExchangeHistoryFeed, Market } from './feed.js';
import { isBeforeCollected } from './hours.js';
import { pickTraded, toCandidates, type ItemIdCandidates } from './item-ids.js';
import { marketsOf, priceItem, toLeagueTrades, UNIT_ITEM_IDS } from './pricing.js';
import {
    loadBaseItems,
    loadDueHours,
    loadLeagueItems,
    loadTotals,
    planMissedHours,
    saveHour,
    type CategoryTotals,
    type HourOutcome,
    type LeagueHourPrices,
    type LeagueItem,
    type MissedHour,
} from './store.js';

/** A pass gives up after this many files in a row that could not be used: the source is down or has changed. */
const MAX_FAILURES_IN_A_ROW = 3;

export interface PriceBackfillOptions {
    db: Kysely<Database>;
    game: Game;
    feed: ExchangeHistoryFeed;
    signal?: AbortSignal;
    now?: () => Date;
    onProblem?: (message: string) => void;
}

/**
 * - `idle`: no hour is due.
 * - `waiting`: hours are due, but none of the items has an id yet, which takes a game-data load.
 * - `ran`: files were fetched. `stopped` says why the pass ended early; the hours left are due in the next one.
 */
export type PriceBackfillResult =
    | { status: 'idle' }
    | { status: 'waiting'; hours: number }
    | {
          status: 'ran';
          files: number;
          stopped: string | null;
          totals: CategoryTotals[];
          /** Items the game data has no id for, or more than one traded id, as "Category: name". */
          unmapped: string[];
      };

/** The items of one league to price, and what their ids may be. */
interface LeaguePlan {
    items: LeagueItem[];
    candidates: ItemIdCandidates;
}

interface PassState {
    options: PriceBackfillOptions;
    leagues: Map<string, LeaguePlan>;
    unmapped: Set<string>;
    now: () => Date;
}

const toLabel = (item: LeagueItem): string => `${item.category}: ${item.name}`;

async function loadLeaguePlans({ db, game }: PriceBackfillOptions, due: MissedHour[]): Promise<Map<string, LeaguePlan>> {
    const plans = new Map<string, LeaguePlan>();

    for (const league of new Set(due.map((entry) => entry.league))) {
        const categories = [...new Set(due.filter((entry) => entry.league === league).map((entry) => entry.category))];
        const items = await loadLeagueItems(db, game, league, categories);
        const names = [...new Set(items.map((item) => item.name))];

        plans.set(league, { items, candidates: toCandidates(items, await loadBaseItems(db, game, names)) });
    }

    return plans;
}

/** True when at least one item of the category has an id. Without one its hours would be marked done with nothing in them. */
function isMapped(plans: Map<string, LeaguePlan>, { league, category }: MissedHour): boolean {
    const plan = plans.get(league);

    return plan?.items.some((item) => item.category === category && plan.candidates.get(item.id)?.length) ?? false;
}

/** What one hour's file says about one league's missed categories. `traded` holds every item id with a market in the file. */
function priceLeague(state: PassState, due: MissedHour[], markets: Market[], traded: ReadonlySet<string>): LeagueHourPrices & { outcomes: HourOutcome[] } {
    const { hour, league } = due[0]!;
    const { items, candidates } = state.leagues.get(league)!;
    const categories = due.map((entry) => entry.category);
    const trades = toLeagueTrades(markets);
    const missed = items.filter((item) => categories.includes(item.category) && (!item.firstCollected || isBeforeCollected(hour, item.firstCollected)));
    const priced = missed.flatMap((item) => {
        const id = pickTraded(candidates.get(item.id) ?? [], traded);

        if (id === 'ambiguous') state.unmapped.add(toLabel(item));

        if (id === null || id === 'ambiguous') return [];

        const price = priceItem(trades, id);

        return price ? [{ item, price, markets: marketsOf(trades, id) }] : [];
    });
    const emptyStatus = markets.length && !trades.rates ? 'no_rates' : 'no_trades';

    return {
        league,
        prices: priced.map(({ item, price }) => ({ itemId: item.id, price })),
        // The divine markets carry the rates every price was converted with.
        markets: [...new Set([...marketsOf(trades, UNIT_ITEM_IDS.divine), ...priced.flatMap((entry) => entry.markets)])],
        outcomes: categories.map((category) => {
            const priceRows = priced.filter((entry) => entry.item.category === category).length;

            return { league, category, status: priceRows ? 'filled' : emptyStatus, priceRows };
        }),
    };
}

function groupBy<T>(entries: T[], toKey: (entry: T) => string | number): T[][] {
    const groups = new Map<string | number, T[]>();

    for (const entry of entries) groups.set(toKey(entry), [...(groups.get(toKey(entry)) ?? []), entry]);

    return [...groups.values()];
}

/** Fetches and stores one hour for everything that misses it. Returns why it failed, or null. */
async function fillHour(state: PassState, due: MissedHour[]): Promise<{ reason: string; refused: boolean } | null> {
    const { db, game, feed, signal } = state.options;
    const { hour } = due[0]!;
    const answer = await feed.fetchHour(hour, signal);
    const write = { game, hour, url: feed.urlOf(hour), now: state.now() };
    const saveAll = (status: 'missing' | 'failed') =>
        saveHour(db, { ...write, leagues: [], outcomes: due.map(({ league, category }) => ({ league, category, status, priceRows: 0 })) });

    if (answer.kind === 'missing') {
        await saveAll('missing');

        return null;
    }

    if (answer.kind === 'failed') {
        await saveAll('failed');

        return answer;
    }

    try {
        const traded = new Set(answer.markets.flatMap((market) => market.market_pair));
        const leagues = groupBy(due, (entry) => entry.league).map((entries) =>
            priceLeague(
                state,
                entries,
                answer.markets.filter((market) => market.league === entries[0]!.league),
                traded,
            ),
        );

        await saveHour(db, { ...write, leagues: leagues.filter((league) => league.prices.length), outcomes: leagues.flatMap((league) => league.outcomes) });

        return null;
    } catch (error) {
        // With the database down this throws too, and ends the pass; otherwise the trouble is this file's alone.
        await saveAll('failed');

        return { reason: 'Could not be stored: ' + (error instanceof Error ? error.message : String(error)), refused: false };
    }
}

/** Works through the hours one file at a time. Returns how many files it asked for, and why it stopped early (or null). */
async function fillHours(state: PassState, hours: MissedHour[][]): Promise<{ files: number; stopped: string | null }> {
    const { signal, onProblem } = state.options;
    let files = 0;
    let failuresInARow = 0;

    for (const due of hours) {
        if (signal?.aborted) return { files, stopped: 'shutting down' };

        files += 1;

        const failure = await fillHour(state, due);

        failuresInARow = failure ? failuresInARow + 1 : 0;

        if (!failure) continue;

        onProblem?.(`Price backfill: no prices for ${due[0]!.hour.toISOString()}, tried again in a day: ${failure.reason}`);

        if (failure.refused) return { files, stopped: 'the source refuses requests' };

        if (failuresInARow >= MAX_FAILURES_IN_A_ROW) return { files, stopped: `${failuresInARow} files in a row failed` };
    }

    return { files, stopped: null };
}

/**
 * One pass of the price backfill: works out which hours of which categories were never collected, and fills them from
 * GGG's hourly exchange history, one file at a time. Each finished hour is recorded, so the next pass (or the next
 * process) carries on after it. Throws when the database fails, or when `signal` aborts a request in flight.
 */
export async function runPriceBackfill(options: PriceBackfillOptions): Promise<PriceBackfillResult> {
    const { db, game } = options;
    const now = options.now ?? (() => new Date());

    await planMissedHours(db, game);

    const due = await loadDueHours(db, game, now());

    if (!due.length) return { status: 'idle' };

    const leagues = await loadLeaguePlans(options, due);
    const ready = due.filter((entry) => isMapped(leagues, entry));
    const hours = groupBy(ready, (entry) => entry.hour.getTime());

    if (!hours.length) return { status: 'waiting', hours: groupBy(due, (entry) => entry.hour.getTime()).length };

    const unmapped = new Set([...leagues.values()].flatMap((plan) => plan.items.filter((item) => !plan.candidates.get(item.id)?.length).map(toLabel)));
    const state: PassState = { options, leagues, unmapped, now };
    const { files, stopped } = await fillHours(state, hours);

    return { status: 'ran', files, stopped, totals: await loadTotals(db, game), unmapped: [...unmapped].sort() };
}

function describeTotals({ league, category, counts, priceRows }: CategoryTotals): string {
    const parts = [
        `${counts.filled ?? 0} hours filled (${priceRows} prices)`,
        `${(counts.no_trades ?? 0) + (counts.no_rates ?? 0)} without trades`,
        `${counts.missing ?? 0} without a file`,
        `${counts.failed ?? 0} failed`,
        `${counts.pending ?? 0} to go`,
    ];

    return `Price backfill, ${league}, ${category}: ${parts.join(', ')}`;
}

/** The lines for the log: one for the pass, then one per league and category. */
export function describeBackfill(result: PriceBackfillResult): string[] {
    if (result.status === 'idle') return [];

    if (result.status === 'waiting') return [`Price backfill: ${result.hours} hours wait for game data, which holds the item ids`];

    return [
        `Price backfill: ${result.files} files read` + (result.stopped ? `, stopped early: ${result.stopped}` : ''),
        ...result.totals.map(describeTotals),
        ...(result.unmapped.length ? [`Price backfill: items left out, no single item id for the name: ${result.unmapped.join(', ')}`] : []),
    ];
}
