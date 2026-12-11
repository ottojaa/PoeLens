import type { Game, ListRank, MoverWindow, PriceChange, PriceRow, Unit } from '@poelens/shared';
import type { Kysely } from 'kysely';
import type { Database } from '../../db/schema.js';
import { resolveLeague } from './context.js';
import { loadPriceRows } from './rows.js';
import { loadLatestSnapshots } from './snapshots.js';

const WINDOW_KEY: Record<MoverWindow, keyof PriceChange> = { '1h': 'h1', '24h': 'h24', '7d': 'd7' };

export interface RankedListQuery {
    game: Game;
    /** A league name, or `'current'`. */
    league: string;
    categories: string[];
    /** The unit rows are ranked and their changes measured in: changes in different units do not rank against each other. */
    unit: Unit;
    rank: ListRank;
    window: MoverWindow;
    /** The fewest listings (or, for an exchange item, the lowest traded value in divine) an item needs. */
    minListings: number;
    /** The least an item is worth, in `minValueUnit`; 0 for no floor. */
    minValue: number;
    minValueUnit: Unit;
    /** For a rise or fall: the least it must have moved, in percent. */
    minChangePct: number;
    limit: number;
}

export interface RankedList {
    rows: PriceRow[];
    /** The fallers, when risers and fallers are ranked side by side; empty otherwise. */
    fallers: PriceRow[];
    /** How many rows passed the filters before the limit cut them. */
    total: number;
}

interface Moved {
    row: PriceRow;
    change: number;
}

const byName = (a: PriceRow, b: PriceRow): number => a.item.name.localeCompare(b.item.name);

/** Rows that rose (or fell) by at least the threshold over the window, the strongest first. */
function toMovers(rows: readonly PriceRow[], query: RankedListQuery, direction: 1 | -1): PriceRow[] {
    const key = WINDOW_KEY[query.window];

    return rows
        .map((row) => ({ row, change: row.change[key] }))
        .filter((entry): entry is Moved => entry.change !== null && entry.change * direction > 0 && entry.change * direction >= query.minChangePct)
        .sort((a, b) => (b.change - a.change) * direction || byName(a.row, b.row))
        .map((entry) => entry.row);
}

function passesFilters(row: PriceRow, query: RankedListQuery): boolean {
    return (row.liquidity?.value ?? 0) >= query.minListings && row.prices[query.minValueUnit] >= query.minValue;
}

function toRanked(rows: readonly PriceRow[], query: RankedListQuery): RankedList {
    if (query.rank === 'price') {
        const sorted = [...rows].sort((a, b) => b.prices.divine - a.prices.divine || byName(a, b));

        return { rows: sorted.slice(0, query.limit), fallers: [], total: sorted.length };
    }

    const risers = query.rank === 'fallers' ? [] : toMovers(rows, query, 1);
    const fallers = query.rank === 'risers' ? [] : toMovers(rows, query, -1);

    if (query.rank === 'fallers') return { rows: fallers.slice(0, query.limit), fallers: [], total: fallers.length };

    return { rows: risers.slice(0, query.limit), fallers: fallers.slice(0, query.limit), total: risers.length + fallers.length };
}

/**
 * The latest confident prices of some categories, filtered by liquidity, value and (for a rise or fall) the size of the
 * move, then ranked by value or by how far they moved over the window. A low-confidence price never makes the list.
 */
export async function getRankedList(db: Kysely<Database>, query: RankedListQuery): Promise<RankedList> {
    const { game, league } = await resolveLeague(db, query);
    const snapshots = await loadLatestSnapshots(db, game, league.name, query.categories);
    const rows = await loadPriceRows(db, {
        game,
        unit: query.unit,
        rawIds: snapshots.map((snapshot) => snapshot.rawId),
        times: snapshots.map((snapshot) => snapshot.time),
        includeLowConfidence: false,
    });

    return toRanked(
        rows.filter((row) => passesFilters(row, query)),
        query,
    );
}
