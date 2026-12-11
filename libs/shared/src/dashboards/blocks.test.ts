import { describe, expect, it } from 'vitest';
import { BLOCK_TYPES, type Block, BlockSchema, toDataBlock } from './blocks.js';

const SAMPLES = {
    price: { id: 'p', type: 'price', v: 1, name: 'Rates', items: [1, 2], quote: 3, display: 'card', range: '30d' },
    list: {
        id: 'l',
        type: 'list',
        v: 1,
        scope: { categories: ['Ritual'] },
        rank: 'risers',
        window: '1h',
        minListings: 50,
        minValue: 2,
        minValueUnit: 'exalted',
        minChangePct: 10,
        limit: 6,
    },
    text: { id: 't', type: 'text', v: 1, markdown: '[poe2db](https://poe2db.tw): bases' },
    heading: { id: 'h', type: 'heading', v: 1, text: 'Currency' },
} satisfies Record<(typeof BLOCK_TYPES)[number], Block>;

describe('the four block types', () => {
    it('are price, list, text and heading, and each sample parses', () => {
        expect(BLOCK_TYPES).toEqual(['price', 'list', 'text', 'heading']);

        for (const type of BLOCK_TYPES) expect(BlockSchema.safeParse(SAMPLES[type]).success).toBe(true);
    });

    it('refuses the old types and unknown versions', () => {
        expect(BlockSchema.safeParse({ id: 'x', type: 'item', v: 1, item: 5 }).success).toBe(false);
        expect(BlockSchema.safeParse({ ...SAMPLES.text, v: 2 }).success).toBe(false);
    });

    it('defaults a price block to rows in the panel unit over 7 days', () => {
        expect(BlockSchema.parse({ id: 'p', type: 'price', v: 1, items: [5] })).toMatchObject({ quote: null, display: 'row', range: '7d' });
    });

    it('needs at least one item, never the same one twice, and ids the database holds', () => {
        expect(BlockSchema.safeParse({ ...SAMPLES.price, items: [] }).success).toBe(false);
        expect(BlockSchema.safeParse({ ...SAMPLES.price, items: [1, 1] }).success).toBe(false);
        expect(BlockSchema.safeParse({ ...SAMPLES.price, items: [2_147_483_648] }).success).toBe(false);
    });

    it('defaults a list to the price ranking of every category, unfiltered', () => {
        expect(BlockSchema.parse({ id: 'l', type: 'list', v: 1 })).toMatchObject({
            scope: { group: 'all' },
            rank: 'price',
            window: '24h',
            minListings: 0,
            minValue: 0,
            minValueUnit: 'divine',
            minChangePct: 0,
            limit: 5,
        });
    });

    it('keeps a list within its row cap and its window to the mover windows', () => {
        expect(BlockSchema.safeParse({ ...SAMPLES.list, limit: 51 }).success).toBe(false);
        expect(BlockSchema.safeParse({ ...SAMPLES.list, limit: 0 }).success).toBe(false);
        expect(BlockSchema.safeParse({ ...SAMPLES.list, window: '3h' }).success).toBe(false);
        expect(BlockSchema.safeParse({ ...SAMPLES.list, rank: 'risers_and_fallers' }).success).toBe(true);
    });

    it('limits text and heading length', () => {
        expect(BlockSchema.safeParse({ ...SAMPLES.text, markdown: 'x'.repeat(4001) }).success).toBe(false);
        expect(BlockSchema.safeParse({ ...SAMPLES.heading, text: 'x'.repeat(81) }).success).toBe(false);
        expect(BlockSchema.safeParse({ ...SAMPLES.heading, text: '' }).success).toBe(true);
    });
});

describe('toDataBlock', () => {
    it('keeps the items and quote of a price block, and its range only when it draws charts', () => {
        expect(toDataBlock(SAMPLES.price)).toEqual({ id: 'p', type: 'price', items: [1, 2], quote: 3, chart: null });
        expect(toDataBlock({ ...SAMPLES.price, display: 'row' })).toEqual(toDataBlock(SAMPLES.price));
        expect(toDataBlock({ ...SAMPLES.price, display: 'chart' })).toEqual({ id: 'p', type: 'price', items: [1, 2], quote: 3, chart: '30d' });
    });

    it('keeps every setting of a list but its name', () => {
        const { v: _v, ...data } = SAMPLES.list;

        expect(toDataBlock({ ...SAMPLES.list, name: 'Mine' })).toEqual(data);
    });

    it('gives text and headings no data', () => {
        expect(toDataBlock(SAMPLES.text)).toBeNull();
        expect(toDataBlock(SAMPLES.heading)).toBeNull();
    });
});
