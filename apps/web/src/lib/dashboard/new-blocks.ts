import {
    ListBlockSchema,
    MAX_PANELS,
    place,
    type Block,
    type HeadingBlock,
    type ListBlock,
    type ListRank,
    type MoverWindow,
    type Panel,
    type PriceBlock,
    type SortDirection,
    type SortKey,
    type TextBlock,
} from '@poelens/shared';

/** The size a new panel starts at, in grid columns and rows. */
export const NEW_PANEL_SIZE = { w: 4, h: 10 } as const;

/** A fresh id for a panel or block: unique within a dashboard in practice, and valid for the schema. */
export function newId(prefix: string): string {
    return prefix + '-' + crypto.randomUUID().replace(/-/g, '').slice(0, 10);
}

/** A blank, untitled panel at the bottom of the grid, or undefined when the dashboard already holds as many as it can. */
export function newPanel(panels: readonly Panel[]): Panel | undefined {
    if (panels.length >= MAX_PANELS) return undefined;

    return { id: newId('panel'), title: '', ...place(panels, NEW_PANEL_SIZE), hideOnPhone: false, unit: null, blocks: [] };
}

export function newTextBlock(markdown = ''): TextBlock {
    return { id: newId('b'), type: 'text', v: 1, markdown };
}

export function newHeadingBlock(text = ''): HeadingBlock {
    return { id: newId('b'), type: 'heading', v: 1, text };
}

/** One Price block of the items, as rows in the panel's unit. */
export function newPriceBlock(items: readonly number[]): PriceBlock {
    return { id: newId('b'), type: 'price', v: 1, items: [...items], quote: null, display: 'row', range: '7d' };
}

/** A List at its defaults: the most valuable items of every category. */
export function newListBlock(): ListBlock {
    return ListBlockSchema.parse({ id: newId('b'), type: 'list', v: 1 });
}

/** The same block under a new id. */
export function toDuplicate(block: Block): Block {
    return { ...block, id: newId('b') };
}

/** The part of the economy page's view a List saved from it keeps. */
export interface TableView {
    sort: SortKey;
    dir: SortDirection;
    min: number;
}

/** How many rows a List saved from the economy page shows. */
export const SAVED_LIST_ROWS = 20;

const SORT_WINDOW: Partial<Record<SortKey, MoverWindow>> = { h1: '1h', h24: '24h', d7: '7d', trend: '7d' };

/**
 * The List nearest what the economy page shows: its category, its liquidity floor, and its sort where a List can rank
 * that way (a change sorted high first is risers, low first fallers; everything else ranks by value).
 */
export function toListBlock(category: string, view: TableView): ListBlock {
    const window = SORT_WINDOW[view.sort];
    const rank: ListRank = window ? (view.dir === 'asc' ? 'fallers' : 'risers') : 'price';

    return ListBlockSchema.parse({
        id: newId('b'),
        type: 'list',
        v: 1,
        scope: { categories: [category] },
        rank,
        window: window ?? '24h',
        minListings: view.min,
        limit: SAVED_LIST_ROWS,
    });
}
