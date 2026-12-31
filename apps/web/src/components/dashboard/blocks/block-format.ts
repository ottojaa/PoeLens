import {
    toScopeLabel,
    type Category,
    type HistoryRange,
    type ItemRef,
    type ListBlock,
    type ListRank,
    type MoverWindow,
    type PriceChange,
    type Unit,
} from '@poelens/shared';
import { UNIT_SHORT } from '@/lib/economy/units';
import { formatCount } from '@/lib/format';

/** The letter a unit's small tile shows. */
export const UNIT_LETTER: Record<Unit, string> = { divine: 'D', exalted: 'E', chaos: 'C' };

export const MOVER_WINDOW_LABEL: Record<MoverWindow, string> = { '1h': '1 h', '24h': '24 h', '7d': '7 days' };

export const RANGE_LABEL: Record<HistoryRange, string> = { '24h': '24 hours', '7d': '7 days', '30d': '30 days', league: 'this league' };

/** Which of a row's three changes a mover window ranks by. */
export const MOVER_CHANGE_KEY = { '1h': 'h1', '24h': 'h24', '7d': 'd7' } as const satisfies Record<MoverWindow, keyof PriceChange>;

const RANK_LABEL: Record<ListRank, string> = { price: 'by price', risers: 'risers', fallers: 'fallers', risers_and_fallers: 'risers and fallers' };

/** "Chaos Orb in Vaal Orb": one item priced in another. */
export function toPairName(a: Pick<ItemRef, 'name'>, b: Pick<ItemRef, 'name'>): string {
    return a.name + ' in ' + b.name;
}

function formatNumber(value: number): string {
    return String(Math.round(value * 100) / 100);
}

function capitalize(text: string): string {
    return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The line above a List: "Ritual · by price" or "All uniques · risers · 24 h". The block's own name replaces it. */
export function toListTitle(categories: readonly Category[], block: Pick<ListBlock, 'name' | 'scope' | 'rank' | 'window'>): string {
    if (block.name) return block.name;

    const scope = capitalize(toScopeLabel(categories, block.scope));

    return block.rank === 'price' ? scope + ' · ' + RANK_LABEL.price : scope + ' · ' + RANK_LABEL[block.rank] + ' · ' + MOVER_WINDOW_LABEL[block.window];
}

/** A List's filters as the chips under its title: "50+ listings", "2+ ex", "10%+ move". A filter that is off has no chip. */
export function toListChips(block: Pick<ListBlock, 'rank' | 'minListings' | 'minValue' | 'minValueUnit' | 'minChangePct'>): string[] {
    return [
        ...(block.minListings > 0 ? [formatCount(block.minListings) + '+ listings'] : []),
        ...(block.minValue > 0 ? [formatNumber(block.minValue) + '+ ' + UNIT_SHORT[block.minValueUnit]] : []),
        ...(block.rank !== 'price' && block.minChangePct > 0 ? [formatNumber(block.minChangePct) + '%+ move'] : []),
    ];
}

/** The title of one item's chart: "Original Sin · 7 days", or "Chaos Orb in Vaal Orb · 7 days". */
export function toChartTitle(item: Pick<ItemRef, 'name'>, quote: Pick<ItemRef, 'name'> | null, range: HistoryRange): string {
    return (quote ? toPairName(item, quote) : item.name) + ' · ' + RANGE_LABEL[range];
}
