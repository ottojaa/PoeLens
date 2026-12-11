import { NotFoundError, toHistoryWindow, type HistoryRange, type PriceChartEntry, type UnitChoice } from '@poelens/shared';
import type { Kysely } from 'kysely';
import type { Database } from '../../../db/schema.js';
import { getHistory, getPairSeries, resolveLeague } from '../../prices/index.js';
import type { ResolverContext } from './types.js';

/** When a league was first seen: where the "league" range starts. Undefined for a league the catalog does not have. */
async function loadLeagueStart(db: Kysely<Database>, context: ResolverContext): Promise<string | undefined> {
    const { game, league } = await resolveLeague(db, context);
    const row = await db.selectFrom('leagues').select('first_seen').where('game', '=', game).where('name', '=', league.name).executeTakeFirst();

    return row?.first_seen.toISOString();
}

export interface ChartQuery {
    item: number;
    quote: number | null;
    range: HistoryRange;
    unit: UnitChoice;
}

async function loadChart(db: Kysely<Database>, context: ResolverContext, query: ChartQuery): Promise<PriceChartEntry | null> {
    const leagueStart = query.range === 'league' ? await loadLeagueStart(db, context) : undefined;
    const window = toHistoryWindow(query.range, leagueStart, context.now);

    if (!window) return null;

    if (query.quote !== null) {
        const series = await getPairSeries(db, {
            game: context.game,
            league: context.league,
            a: query.item,
            b: query.quote,
            bucket: window.bucket,
            from: new Date(window.from),
            to: context.now,
        });

        return { kind: 'chart', item: series.a, quote: series.b, unit: null, points: series.points };
    }

    const history = await getHistory(db, {
        game: context.game,
        league: context.league,
        item: query.item,
        unit: query.unit,
        bucket: window.bucket,
        from: window.from,
        to: context.now.toISOString(),
        includeLowConfidence: false,
    });

    return { kind: 'chart', item: history.item, quote: null, unit: history.unit, points: history.points };
}

/**
 * One item's price history in the panel's unit (Auto picks one unit for the whole line, as the item page does), or its
 * rate in `quote`. The range maps to a bucket and a start the way the item page maps it. An item the catalog no longer
 * has answers null.
 */
export async function fetchPriceChart(db: Kysely<Database>, context: ResolverContext, query: ChartQuery): Promise<PriceChartEntry | null> {
    try {
        return await loadChart(db, context, query);
    } catch (error) {
        if (error instanceof NotFoundError) return null;

        throw error;
    }
}
