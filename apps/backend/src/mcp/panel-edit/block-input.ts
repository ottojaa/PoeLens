import {
    BlockSchema,
    HISTORY_RANGES,
    LIST_RANKS,
    MAX_BLOCK_NAME,
    MAX_HEADING_LENGTH,
    MAX_LIST_ROWS,
    MAX_PRICE_ITEMS,
    MAX_TEXT_LENGTH,
    MOVER_WINDOWS,
    PRICE_DISPLAYS,
    SCOPE_GROUPS,
    UnitSchema,
    type Block,
    type Category,
    type Game,
    type Scope,
} from '@poelens/shared';
import { randomUUID } from 'node:crypto';
import type { Kysely } from 'kysely';
import { z } from 'zod';
import type { Database } from '../../db/schema.js';
import { loadCategories } from '../../services/categories/index.js';
import { ToolError } from '../errors.js';
import { formatUnresolved } from '../format.js';
import { resolveItem } from '../resolve-item.js';

// The blocks as a model writes them: items by name or id, a List's categories as one word, no ids or versions. Every
// block made from these still passes the shared `BlockSchema`, the one the dashboard save checks.

const itemText = z.string().trim().min(1).max(100);
const name = z.string().trim().max(MAX_BLOCK_NAME).describe('A label shown instead of the block’s own title.');

const priceFields = {
    items: z.array(itemText).min(1).max(MAX_PRICE_ITEMS).describe('Exact item names (any case) or numeric ids. Use search_items to find the exact name first.'),
    quote: itemText
        .nullable()
        .describe(
            'Price every item in this item instead of the panel’s unit: items ["Chaos Orb"] with quote "Vaal Orb" shows "Chaos Orb in Vaal Orb", a ratio. Null for the panel’s unit.',
        ),
    display: z.enum(PRICE_DISPLAYS).describe('row (default): one line per item; card: a big number; chart: a small price chart per item.'),
    range: z.enum(HISTORY_RANGES).describe('The chart’s time range, for display "chart". Default 7d.'),
    name,
};

const listFields = {
    category: z
        .string()
        .trim()
        .min(1)
        .max(60)
        .describe(`What to list: ${SCOPE_GROUPS.join(', ')} (groups of categories), or one category id such as Currency or Ritual. Default all.`),
    rank: z
        .enum(LIST_RANKS)
        .describe('price (default): most valuable first; risers or fallers: biggest change over `window`; risers_and_fallers: both side by side.'),
    window: z.enum(MOVER_WINDOWS).describe('The window a rise or fall is measured over. Default 24h.'),
    limit: z.number().int().min(1).max(MAX_LIST_ROWS).describe('How many rows (per side for risers_and_fallers). Default 5.'),
    minListings: z.number().min(0).describe('Leave out items with fewer listings than this. Default 0.'),
    minValue: z.number().min(0).describe('Leave out items worth less than this, in minValueUnit. Default 0 (no floor).'),
    minValueUnit: UnitSchema.describe('The unit of minValue. Default divine.'),
    minChangePct: z.number().min(0).describe('For risers or fallers: leave out changes smaller than this many percent. Default 0.'),
    name,
};

const markdown = z
    .string()
    .max(MAX_TEXT_LENGTH)
    .describe('Markdown. Each line becomes a text block of its own. Links as [label](https://...), lists as "- item".');
const headingText = z.string().trim().max(MAX_HEADING_LENGTH).describe('The section title. Empty for a plain divider.');

export const BlockInputSchema = z.discriminatedUnion('type', [
    z.object({ type: z.literal('price'), items: priceFields.items, ...z.object(priceFields).omit({ items: true }).partial().shape }),
    z.object({ type: z.literal('list'), ...z.object(listFields).partial().shape }),
    z.object({ type: z.literal('text'), markdown }),
    z.object({ type: z.literal('heading'), text: headingText }),
]);

/** The fields an update may change. Only those of the block's own type apply. */
export const BlockChangesSchema = z
    .object({ ...priceFields, ...listFields, markdown, text: headingText })
    .partial()
    .describe('Only the fields to change. Fields of another block type are refused.');

export type BlockInput = z.infer<typeof BlockInputSchema>;
export type BlockChanges = z.infer<typeof BlockChangesSchema>;

/** The fields each block type takes from a change. */
const CHANGEABLE: Record<Block['type'], readonly string[]> = {
    price: Object.keys(priceFields),
    list: Object.keys(listFields),
    text: ['markdown'],
    heading: ['text'],
};

interface Lookup {
    db: Kysely<Database>;
    game: Game;
}

async function toItemId(lookup: Lookup, text: string): Promise<number> {
    const resolution = await resolveItem(lookup.db, { game: lookup.game, text, guess: false });

    if (resolution.kind !== 'found') throw new ToolError(formatUnresolved(text, resolution, 'write'));

    return resolution.item.id;
}

/** "all", "economy", "uniques", or one category id in any case. */
function toScope(categories: readonly Category[], category: string): Scope {
    const group = SCOPE_GROUPS.find((candidate) => candidate === category.toLowerCase());

    if (group) return { group };

    const match = categories.find((entry) => entry.id.toLowerCase() === category.toLowerCase());

    if (!match)
        throw new ToolError(`Unknown category "${category}". Use ${SCOPE_GROUPS.join(', ')} or one of: ${categories.map((entry) => entry.id).join(', ')}.`);

    return { categories: [match.id] };
}

/** The changes with item names resolved to ids and a category turned into a scope: fields as the block schema has them. */
async function toBlockFields(lookup: Lookup, fields: BlockChanges): Promise<Record<string, unknown>> {
    const { items, quote, category, ...rest } = fields;
    const resolved: Record<string, unknown> = { ...rest };

    if (items) resolved['items'] = await Promise.all(items.map((text) => toItemId(lookup, text)));

    if (quote !== undefined) resolved['quote'] = quote === null ? null : await toItemId(lookup, quote);

    if (category !== undefined) resolved['scope'] = toScope(await loadCategories(lookup.db, lookup.game), category);

    return resolved;
}

function parseBlock(raw: Record<string, unknown>): Block {
    const parsed = BlockSchema.safeParse(raw);

    if (parsed.success) return parsed.data;

    const problems = parsed.error.issues.map((issue) => (issue.path.length ? issue.path.join('.') + ': ' : '') + issue.message);

    throw new ToolError('The block is not valid: ' + problems.join('; ') + '. Nothing was changed.');
}

/** Text as the editor keeps it: one block per non-empty line, the first keeping `id`. */
function toTextBlocks(id: string, text: string): Block[] {
    const lines = text.split('\n').filter((line) => line.trim() !== '');

    if (!lines.length) throw new ToolError('The text is empty: give at least one line. Nothing was changed.');

    return lines.map((line, index) => parseBlock({ id: index === 0 ? id : randomUUID(), v: 1, type: 'text', markdown: line }));
}

/** The blocks one input makes: one, or one per line for text. Each gets a fresh id. */
export async function toBlocks(lookup: Lookup, input: BlockInput): Promise<Block[]> {
    if (input.type === 'text') return toTextBlocks(randomUUID(), input.markdown);

    const { type, ...fields } = input;

    return [parseBlock({ id: randomUUID(), v: 1, type, ...(await toBlockFields(lookup, fields)) })];
}

/** The block with the changes applied, keeping its id (several blocks when changed text has several lines). */
export async function toChangedBlocks(lookup: Lookup, block: Block, changes: BlockChanges): Promise<Block[]> {
    const given = Object.keys(changes).filter((key) => changes[key as keyof BlockChanges] !== undefined);
    const foreign = given.filter((key) => !CHANGEABLE[block.type].includes(key));

    if (foreign.length) {
        throw new ToolError(`A ${block.type} block has no ${foreign.join(', ')}: it takes ${CHANGEABLE[block.type].join(', ')}. Nothing was changed.`);
    }

    if (!given.length) throw new ToolError('No changes given. Nothing was changed.');

    if (block.type === 'text' && changes.markdown !== undefined) return toTextBlocks(block.id, changes.markdown);

    return [parseBlock({ ...block, ...(await toBlockFields(lookup, changes)) })];
}
