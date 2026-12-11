import type { PriceBlock, PriceEntry } from '@poelens/shared';

/** How one entry of a Price block is drawn. */
export type PriceView = 'chart' | 'item-row' | 'item-card' | 'pair-row' | 'pair-card';

/** The view for one entry: a chart, or a row or card for an item in the panel's unit or priced in another item. */
export function toPriceView(display: PriceBlock['display'], entry: PriceEntry): PriceView {
    if (entry.kind === 'chart') return 'chart';

    if (entry.kind === 'pair') return display === 'card' ? 'pair-card' : 'pair-row';

    return display === 'card' ? 'item-card' : 'item-row';
}
