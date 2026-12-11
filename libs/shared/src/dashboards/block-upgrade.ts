import type { MoverWindow } from '../api/schemas/prices.js';
import { MAX_TEXT_LENGTH } from './block-base.js';
import { MAX_LIST_ROWS, type ListBlock, type ListRank, type PriceBlock, type TextBlock } from './blocks.js';
import { LegacyBlockSchema, LEGACY_BLOCK_TYPES, type LegacyBlock, type LegacyScreenerBlock, type LegacyTableBlock } from './legacy-blocks.js';
import { MAX_BLOCKS } from './limits.js';

type Raw = Record<string, unknown>;

/** The longest a block id may be, less room for a "-n" suffix that keeps it unique. */
const ID_STEM = 56;

const MOVER_WINDOW_HOURS: Record<MoverWindow, number> = { '1h': 1, '24h': 24, '7d': 168 };

function isRecord(value: unknown): value is Raw {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isLegacyType(value: unknown): boolean {
    return LEGACY_BLOCK_TYPES.some((type) => type === value);
}

/** The mover window nearest a screener's hours, measured as a ratio: 3 hours is nearer 1 hour than a day. */
function toNearestWindow(hours: number): MoverWindow {
    const distance = (window: MoverWindow) => Math.abs(Math.log(hours / MOVER_WINDOW_HOURS[window]));

    return (['1h', '24h', '7d'] as const).reduce((best, window) => (distance(window) < distance(best) ? window : best));
}

const TABLE_WINDOW: Partial<Record<LegacyTableBlock['sort'], MoverWindow>> = { h1: '1h', h24: '24h', d7: '7d', trend: '7d' };

function fromTable(block: LegacyTableBlock): ListBlock {
    const window = TABLE_WINDOW[block.sort];
    const rank: ListRank = window ? (block.dir === 'asc' ? 'fallers' : 'risers') : 'price';

    return toList(block, {
        scope: { categories: [block.category] },
        rank,
        window: window ?? '24h',
        minListings: block.minLiquidity,
        limit: block.limit,
    });
}

function fromScreener(block: LegacyScreenerBlock): ListBlock {
    return toList(block, {
        scope: block.scope,
        rank: block.direction === 'up' ? 'risers' : 'fallers',
        window: toNearestWindow(block.windowHours),
        minListings: block.minLiquidity,
        minValue: block.minDivine ?? 0,
        minChangePct: block.minChangePct,
        limit: block.limit,
    });
}

function toList(block: { id: string; name?: string | undefined }, settings: Partial<ListBlock> & Pick<ListBlock, 'scope' | 'rank' | 'limit'>): ListBlock {
    return {
        id: block.id,
        v: 1,
        type: 'list',
        ...(block.name && { name: block.name }),
        window: '24h',
        minListings: 0,
        minValue: 0,
        minValueUnit: 'divine',
        minChangePct: 0,
        ...settings,
        limit: Math.min(settings.limit, MAX_LIST_ROWS),
    };
}

function toPrice(block: { id: string; name?: string | undefined }, settings: Pick<PriceBlock, 'items'> & Partial<PriceBlock>): PriceBlock {
    return { id: block.id, v: 1, type: 'price', ...(block.name && { name: block.name }), quote: null, display: 'row', range: '7d', ...settings };
}

/** A note becomes one text block per line that has something on it; the first keeps the note's id. */
function fromNote(id: string, markdown: string): TextBlock[] {
    const lines = markdown.split('\n').filter((line) => line.trim() !== '');

    return lines.map((line, index) => ({ id: index === 0 ? id : id.slice(0, ID_STEM) + '-' + index, v: 1, type: 'text', markdown: line.trimEnd() }));
}

/** The nearest current blocks to one of the eight old ones. */
function fromLegacy(block: LegacyBlock): (PriceBlock | ListBlock | TextBlock)[] {
    switch (block.type) {
        case 'item':
            return [toPrice(block, { items: [block.item], display: block.display === 'card' ? 'card' : 'row' })];
        case 'pair':
            return [toPrice(block, { items: [block.a], quote: block.b })];
        case 'chart':
            return [toPrice(block, { items: [block.item], quote: block.quote, display: 'chart', range: block.range })];
        case 'note':
            return fromNote(block.id, block.markdown);
        case 'table':
            return [fromTable(block)];
        case 'movers':
            return [toList(block, { scope: block.scope, rank: 'risers_and_fallers', window: block.window, limit: block.limit })];
        case 'screener':
            return [fromScreener(block)];
    }
}

/** One stored block as current blocks. A block that is neither current nor a readable old one comes back as is, to fail validation. */
export function upgradeBlock(raw: unknown): unknown[] {
    if (!isRecord(raw) || !isLegacyType(raw.type)) return [raw];

    const legacy = LegacyBlockSchema.safeParse(raw);

    return legacy.success ? fromLegacy(legacy.data) : [raw];
}

function isText(block: unknown): block is Raw & { markdown: string } {
    return isRecord(block) && block.type === 'text' && typeof block.markdown === 'string';
}

/** Joins neighbouring text blocks, last first, until the panel is within its cap (a long old note could split past it). */
function foldOverflow(blocks: unknown[]): unknown[] {
    const folded = [...blocks];

    for (let index = folded.length - 1; index > 0 && folded.length > MAX_BLOCKS; index--) {
        const [above, below] = [folded[index - 1], folded[index]];

        if (!isText(above) || !isText(below) || above.markdown.length + below.markdown.length + 1 > MAX_TEXT_LENGTH) continue;

        folded.splice(index - 1, 2, { ...above, markdown: above.markdown + '\n' + below.markdown });
    }

    return folded;
}

/** Gives a block whose id was already taken (two lines of a split note meeting an existing id) a free one. */
function withUniqueIds(panels: unknown[]): unknown[] {
    const seen = new Set<string>();

    const claim = (id: string): string => {
        let free = id;

        for (let n = 2; seen.has(free); n++) free = id.slice(0, ID_STEM) + '-' + n;

        seen.add(free);

        return free;
    };

    return panels.map((panel) => {
        if (!isRecord(panel) || !Array.isArray(panel.blocks)) return panel;

        return { ...panel, blocks: panel.blocks.map((block) => (isRecord(block) && typeof block.id === 'string' ? { ...block, id: claim(block.id) } : block)) };
    });
}

/** Converts every block of stored panels (any JSON) to the current types, so dashboards saved before them still parse. */
export function upgradePanels(raw: unknown): unknown {
    if (!Array.isArray(raw)) return raw;

    const upgraded = raw.map((panel: unknown) => {
        if (!isRecord(panel) || !Array.isArray(panel.blocks)) return panel;

        return { ...panel, blocks: foldOverflow(panel.blocks.flatMap(upgradeBlock)) };
    });

    return withUniqueIds(upgraded);
}
