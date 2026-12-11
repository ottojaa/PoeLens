import { z } from 'zod';
import { HistoryPointSchema, ItemRefSchema, PriceRowSchema, TableRowSchema } from '../api/schemas/prices.js';
import { UnitSchema } from '../domain/units.js';

/** One item priced in the panel's unit, with its last week. `row` is null when the item has no price in the league. */
export const PriceItemEntrySchema = z.object({
    kind: z.literal('item'),
    item: ItemRefSchema,
    row: TableRowSchema.nullable(),
});

/** One item priced in another: how many `b` one `a` buys. */
export const PricePairEntrySchema = z.object({
    kind: z.literal('pair'),
    a: ItemRefSchema,
    b: ItemRefSchema,
    /** Null when either side has no price. */
    price: z.number().nullable(),
    /** The rate's change over 24 hours, in percent (5 is +5%), measured in divine. */
    h24: z.number().nullable(),
    /** The rate's daily closes over the last week, oldest first. */
    sparkline: z.array(z.number()),
    lowConfidence: z.boolean(),
    asOf: z.string().datetime().nullable(),
});

/** One item's price history over the block's range, in the panel's unit, or in `quote` when the block has one. */
export const PriceChartEntrySchema = z.object({
    kind: z.literal('chart'),
    item: ItemRefSchema,
    quote: ItemRefSchema.nullable(),
    /** The unit the points are in; null when they are how many `quote` one `item` buys. */
    unit: UnitSchema.nullable(),
    points: z.array(HistoryPointSchema),
});

export const PriceEntrySchema = z.discriminatedUnion('kind', [PriceItemEntrySchema, PricePairEntrySchema, PriceChartEntrySchema]);

export const PriceBlockDataSchema = z.object({
    type: z.literal('price'),
    /** One per item of the block, in its order; null for an item the catalog no longer has (or, for a chart, whose history failed). */
    entries: z.array(PriceEntrySchema.nullable()),
});

export const ListBlockDataSchema = z.object({
    type: z.literal('list'),
    /** The unit the list is ranked and filtered in; under Auto each row still reads in the unit that suits it. */
    unit: UnitSchema,
    /** The ranked rows; the risers when the block shows risers and fallers side by side. */
    rows: z.array(PriceRowSchema),
    /** The fallers, when the block shows risers and fallers side by side; empty otherwise. */
    fallers: z.array(PriceRowSchema),
    /** How many items passed the filters before the block's row count cut them (risers and fallers together, side by side). */
    total: z.number().int().min(0),
});

export type PriceItemEntry = z.infer<typeof PriceItemEntrySchema>;
export type PricePairEntry = z.infer<typeof PricePairEntrySchema>;
export type PriceChartEntry = z.infer<typeof PriceChartEntrySchema>;
export type PriceEntry = z.infer<typeof PriceEntrySchema>;
export type PriceBlockData = z.infer<typeof PriceBlockDataSchema>;
export type ListBlockData = z.infer<typeof ListBlockDataSchema>;
