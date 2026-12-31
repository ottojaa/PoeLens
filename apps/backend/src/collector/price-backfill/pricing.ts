import type { Unit } from '@poelens/shared';
import { MIN_TRADED_UNITS } from '../sources/poe-ninja/parse.js';
import type { PriceFact } from '../types.js';
import type { Market } from './feed.js';

/** The game's ids of the three currencies prices are kept in. */
export const UNIT_ITEM_IDS: Record<Unit, string> = {
    divine: 'Metadata/Items/Currency/CurrencyModValues',
    exalted: 'Metadata/Items/Currency/CurrencyAddModToRare',
    chaos: 'Metadata/Items/Currency/CurrencyRerollRare',
};

const QUOTES = Object.keys(UNIT_ITEM_IDS) as Unit[];

/** One league's trades in one hour. */
export interface LeagueTrades {
    /** How many of each unit one divine bought. Null when divine traded against exalted or chaos not at all. */
    rates: Record<Unit, number> | null;
    find(a: string, b: string): Market | undefined;
}

export interface HourPrice extends Omit<PriceFact, 'listings'> {
    /** The market the price comes from. */
    market: Market;
}

const toPairKey = (a: string, b: string): string => [a, b].sort().join('|');

/** How many `quote` one `item` cost over the hour, weighted by volume. Null when either side traded nothing. */
function toRatio(market: Market | undefined, item: string, quote: string): number | null {
    const sold = market?.volume_traded[item];
    const paid = market?.volume_traded[quote];

    return sold && paid ? paid / sold : null;
}

export function toLeagueTrades(markets: Market[]): LeagueTrades {
    const byPair = new Map(markets.map((market) => [toPairKey(...market.market_pair), market]));
    const find = (a: string, b: string) => byPair.get(toPairKey(a, b));
    const perDivine = (unit: Unit) => toRatio(find(UNIT_ITEM_IDS.divine, UNIT_ITEM_IDS[unit]), UNIT_ITEM_IDS.divine, UNIT_ITEM_IDS[unit]);
    const exalted = perDivine('exalted');
    const chaos = perDivine('chaos');

    return { rates: exalted && chaos ? { divine: 1, exalted, chaos } : null, find };
}

/** The unit an item id is, when it is one of the three. */
function toOwnUnit(itemId: string): Unit | undefined {
    return QUOTES.find((unit) => UNIT_ITEM_IDS[unit] === itemId);
}

/**
 * An item's price over one hour: the volume-weighted rate of whichever of its divine, exalted and chaos markets traded
 * the most value, converted with the same hour's rates. Markets are never averaged: a market with one odd trade (a
 * 50-divine item swapped for a single divine) would drag the price far off. The three units themselves are priced by
 * the rates, so each is worth exactly one of itself. Null when nothing traded.
 */
export function priceItem(trades: LeagueTrades, itemId: string): HourPrice | null {
    const { rates } = trades;

    if (!rates) return null;

    const quoted = QUOTES.filter((unit) => UNIT_ITEM_IDS[unit] !== itemId).flatMap((unit) => {
        const market = trades.find(itemId, UNIT_ITEM_IDS[unit]);
        const ratio = toRatio(market, itemId, UNIT_ITEM_IDS[unit]);

        if (!market || ratio === null) return [];

        return [{ market, divine: ratio / rates[unit], volume: market.volume_traded[UNIT_ITEM_IDS[unit]]! / rates[unit] }];
    });

    if (!quoted.length) return null;

    const busiest = quoted.reduce((best, entry) => (entry.volume > best.volume ? entry : best));
    const ownUnit = toOwnUnit(itemId);
    const divine = ownUnit ? 1 / rates[ownUnit] : busiest.divine;

    return {
        divine,
        exalted: ownUnit === 'exalted' ? 1 : divine * rates.exalted,
        chaos: ownUnit === 'chaos' ? 1 : divine * rates.chaos,
        volume: busiest.volume,
        lowConfidence: busiest.market.volume_traded[itemId]! < MIN_TRADED_UNITS,
        market: busiest.market,
    };
}

/** Every market of an item a price could have come from: what the archive keeps, so another rule could be applied later. */
export function marketsOf(trades: LeagueTrades, itemId: string): Market[] {
    return QUOTES.flatMap((unit) => trades.find(itemId, UNIT_ITEM_IDS[unit]) ?? []);
}
