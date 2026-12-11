import { z } from 'zod';
import { MoverWindowSchema } from '../api/schemas/prices.js';
import { SORT_KEYS } from '../economy/columns.js';
import { HISTORY_RANGES } from '../economy/history-range.js';
import { BlockIdSchema, ItemIdSchema } from './block-base.js';
import { ScopeSchema } from './scope.js';

// The eight block types dashboards were saved with before Price, List, Text and Heading replaced them. They are only
// read, to be converted (`block-upgrade.ts`); nothing writes them any more. Their defaults are the ones they were
// saved under, so a stored block that left a setting out converts as it used to show.

const legacyBase = { id: BlockIdSchema, v: z.literal(1), name: z.string().optional() };

const LegacyItemSchema = z.object({ ...legacyBase, type: z.literal('item'), item: ItemIdSchema, display: z.enum(['compact', 'card']).default('compact') });

const LegacyPairSchema = z.object({ ...legacyBase, type: z.literal('pair'), a: ItemIdSchema, b: ItemIdSchema });

const LegacyNoteSchema = z.object({ ...legacyBase, type: z.literal('note'), markdown: z.string() });

const LegacyTableSchema = z.object({
    ...legacyBase,
    type: z.literal('table'),
    category: z.string().min(1).max(60),
    sort: z.enum(SORT_KEYS).default('price'),
    dir: z.enum(['asc', 'desc']).default('desc'),
    minLiquidity: z.number().min(0).default(0),
    limit: z.number().int().min(1).default(10),
});

const LegacyMoversSchema = z.object({
    ...legacyBase,
    type: z.literal('movers'),
    scope: ScopeSchema.default({ group: 'all' }),
    window: MoverWindowSchema.default('24h'),
    limit: z.number().int().min(1).default(3),
});

const LegacyScreenerSchema = z.object({
    ...legacyBase,
    type: z.literal('screener'),
    scope: ScopeSchema.default({ group: 'all' }),
    windowHours: z.number().min(1).default(3),
    direction: z.enum(['up', 'down']).default('up'),
    minChangePct: z.number().min(0).default(20),
    minLiquidity: z.number().min(0).default(50),
    minDivine: z.number().min(0).nullable().default(1),
    limit: z.number().int().min(1).default(5),
});

const LegacyChartSchema = z.object({
    ...legacyBase,
    type: z.literal('chart'),
    item: ItemIdSchema,
    quote: ItemIdSchema.nullable().default(null),
    range: z.enum(HISTORY_RANGES).default('7d'),
});

export const LegacyBlockSchema = z.discriminatedUnion('type', [
    LegacyItemSchema,
    LegacyPairSchema,
    LegacyNoteSchema,
    LegacyTableSchema,
    LegacyMoversSchema,
    LegacyScreenerSchema,
    LegacyChartSchema,
]);

export type LegacyBlock = z.infer<typeof LegacyBlockSchema>;
export type LegacyTableBlock = z.infer<typeof LegacyTableSchema>;
export type LegacyScreenerBlock = z.infer<typeof LegacyScreenerSchema>;

export const LEGACY_BLOCK_TYPES = LegacyBlockSchema.options.map((option) => option.shape.type.value);
