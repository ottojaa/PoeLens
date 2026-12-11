import { z } from 'zod';
import { MoverWindowSchema } from '../api/schemas/prices.js';
import { UnitSchema } from '../domain/units.js';
import { MAX_MIN_LIQUIDITY } from '../economy/columns.js';
import { HISTORY_RANGES } from '../economy/history-range.js';
import { blockBase, BlockIdSchema, blockName, ItemIdSchema, MAX_HEADING_LENGTH, MAX_TEXT_LENGTH } from './block-base.js';
import { MAX_BLOCKS } from './limits.js';
import { ScopeSchema } from './scope.js';

/** The most items one Price block holds. */
export const MAX_PRICE_ITEMS = 20;

/** The most rows a List block shows (per side, when it shows risers and fallers side by side). */
export const MAX_LIST_ROWS = 50;

/** The highest value floor a List takes. */
export const MAX_MIN_VALUE = 1_000_000_000;

export const PRICE_DISPLAYS = ['row', 'card', 'chart'] as const;
export const LIST_RANKS = ['price', 'risers', 'fallers', 'risers_and_fallers'] as const;

export type PriceDisplay = (typeof PRICE_DISPLAYS)[number];
export type ListRank = (typeof LIST_RANKS)[number];

const hasNoRepeats = (ids: readonly number[]): boolean => new Set(ids).size === ids.length;

/**
 * Items, each priced in the panel's unit, or, with `quote` set, in that item ("Chaos Orb in Vaal Orb"). `display`
 * shows them as rows, cards or one small chart each; `range` is the chart's.
 */
export const PriceBlockSchema = z.object({
    ...blockBase,
    type: z.literal('price'),
    /** Replaces the block's own title (one item's name, or "A in B") when set. */
    name: blockName,
    items: z.array(ItemIdSchema).min(1).max(MAX_PRICE_ITEMS).refine(hasNoRepeats, 'An item is in the block twice'),
    /** The item every price is quoted in; null for the panel's unit. */
    quote: ItemIdSchema.nullable().default(null),
    display: z.enum(PRICE_DISPLAYS).default('row'),
    range: z.enum(HISTORY_RANGES).default('7d'),
});

/**
 * A category or group of categories, ranked by price, by how far prices rose or fell over a window, or risers and
 * fallers side by side, with the items that fail its filters left out.
 */
export const ListBlockSchema = z.object({
    ...blockBase,
    type: z.literal('list'),
    name: blockName,
    scope: ScopeSchema.default({ group: 'all' }),
    rank: z.enum(LIST_RANKS).default('price'),
    /** The window a rise or fall is measured over. A price ranking shows the 24 hour change and ignores it. */
    window: MoverWindowSchema.default('24h'),
    /** The fewest listings (or, for exchange items, the lowest traded value in divine) an item needs. */
    minListings: z.number().min(0).max(MAX_MIN_LIQUIDITY).default(0),
    /** The least an item is worth, in `minValueUnit`; 0 for no floor. */
    minValue: z.number().min(0).max(MAX_MIN_VALUE).default(0),
    minValueUnit: UnitSchema.default('divine'),
    /** A magnitude: 20 means a rise (or fall) of at least 20% over the window. Ignored by a price ranking. */
    minChangePct: z.number().min(0).max(100_000).default(0),
    limit: z.number().int().min(1).max(MAX_LIST_ROWS).default(5),
});

/** Markdown, without raw HTML or images (the viewer drops both). The editor keeps one line per block. */
export const TextBlockSchema = z.object({
    ...blockBase,
    type: z.literal('text'),
    markdown: z.string().max(MAX_TEXT_LENGTH),
});

/** A section title; an empty one is a plain divider. */
export const HeadingBlockSchema = z.object({
    ...blockBase,
    type: z.literal('heading'),
    text: z.string().trim().max(MAX_HEADING_LENGTH),
});

export const BlockSchema = z.discriminatedUnion('type', [PriceBlockSchema, ListBlockSchema, TextBlockSchema, HeadingBlockSchema]);

export const BlocksSchema = z.array(BlockSchema).max(MAX_BLOCKS);

export type PriceBlock = z.infer<typeof PriceBlockSchema>;
export type ListBlock = z.infer<typeof ListBlockSchema>;
export type TextBlock = z.infer<typeof TextBlockSchema>;
export type HeadingBlock = z.infer<typeof HeadingBlockSchema>;
export type Block = z.infer<typeof BlockSchema>;
export type BlockType = Block['type'];

export const BLOCK_TYPES = BlockSchema.options.map((option) => option.shape.type.value);

// The inputs a block's data depends on, and nothing else: the request body and the page's query key are built from
// these, so typing a line of text, renaming a block or switching rows to cards never refetches.

export const PriceDataBlockSchema = z.object({
    id: BlockIdSchema,
    type: z.literal('price'),
    items: z.array(ItemIdSchema).min(1).max(MAX_PRICE_ITEMS),
    quote: ItemIdSchema.nullable(),
    /** The chart's range when the block is drawn as charts; null for rows and cards, which share one answer. */
    chart: z.enum(HISTORY_RANGES).nullable(),
});

export const ListDataBlockSchema = ListBlockSchema.omit({ v: true, name: true });

export const DataBlockSchema = z.discriminatedUnion('type', [PriceDataBlockSchema, ListDataBlockSchema]);

export type PriceDataBlock = z.infer<typeof PriceDataBlockSchema>;
export type ListDataBlock = z.infer<typeof ListDataBlockSchema>;
export type DataBlock = z.infer<typeof DataBlockSchema>;
export type DataBlockType = DataBlock['type'];

/** The data inputs of a block, or null for a block that shows no data (text, headings). */
export function toDataBlock(block: Block): DataBlock | null {
    if (block.type === 'price') {
        const { id, items, quote, display, range } = block;

        return { id, type: 'price', items, quote, chart: display === 'chart' ? range : null };
    }

    if (block.type === 'list') {
        const { v: _v, name: _name, ...data } = block;

        return data;
    }

    return null;
}
