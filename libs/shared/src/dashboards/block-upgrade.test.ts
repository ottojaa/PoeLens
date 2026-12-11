import { describe, expect, it } from 'vitest';
import { upgradeBlock, upgradePanels } from './block-upgrade.js';
import { PanelsSchema } from './dashboard.js';
import { MAX_BLOCKS } from './limits.js';

/** A panel of every block type dashboards were saved with before the four current ones, as stored. */
const LEGACY_PANEL = {
    id: 'old',
    title: 'Everything',
    x: 0,
    y: 0,
    w: 6,
    h: 20,
    hideOnPhone: false,
    unit: 'exalted',
    blocks: [
        { id: 'i', type: 'item', v: 1, item: 5, name: 'Div', display: 'card' },
        { id: 'p', type: 'pair', v: 1, a: 1, b: 2 },
        { id: 'n', type: 'note', v: 1, markdown: '### Links\n\n- [poe2db](https://poe2db.tw): bases\n' },
        { id: 'h', type: 'heading', v: 1, text: 'Lists' },
        { id: 't', type: 'table', v: 1, category: 'UniqueArmours', sort: 'd7', dir: 'asc', q: 'robe', minLiquidity: 20, columns: ['d7'], limit: 6 },
        { id: 'm', type: 'movers', v: 1, scope: { group: 'uniques' }, window: '7d', limit: 3 },
        {
            id: 's',
            type: 'screener',
            v: 1,
            scope: { categories: ['UniqueWeapons'] },
            windowHours: 3,
            direction: 'down',
            minChangePct: 20,
            minLiquidity: 50,
            minDivine: 1,
            limit: 5,
        },
        { id: 'c', type: 'chart', v: 1, item: 5, quote: 7, range: 'league' },
    ],
};

describe('upgradePanels', () => {
    it('turns all eight old block types into the nearest current blocks, which validate', () => {
        const panels = PanelsSchema.parse(upgradePanels([LEGACY_PANEL]));

        expect(panels[0]?.blocks).toEqual([
            { id: 'i', v: 1, type: 'price', name: 'Div', items: [5], quote: null, display: 'card', range: '7d' },
            { id: 'p', v: 1, type: 'price', items: [1], quote: 2, display: 'row', range: '7d' },
            { id: 'n', v: 1, type: 'text', markdown: '### Links' },
            { id: 'n-1', v: 1, type: 'text', markdown: '- [poe2db](https://poe2db.tw): bases' },
            { id: 'h', v: 1, type: 'heading', text: 'Lists' },
            {
                id: 't',
                v: 1,
                type: 'list',
                scope: { categories: ['UniqueArmours'] },
                rank: 'fallers',
                window: '7d',
                minListings: 20,
                minValue: 0,
                minValueUnit: 'divine',
                minChangePct: 0,
                limit: 6,
            },
            {
                id: 'm',
                v: 1,
                type: 'list',
                scope: { group: 'uniques' },
                rank: 'risers_and_fallers',
                window: '7d',
                minListings: 0,
                minValue: 0,
                minValueUnit: 'divine',
                minChangePct: 0,
                limit: 3,
            },
            {
                id: 's',
                v: 1,
                type: 'list',
                scope: { categories: ['UniqueWeapons'] },
                rank: 'fallers',
                window: '1h',
                minListings: 50,
                minValue: 1,
                minValueUnit: 'divine',
                minChangePct: 20,
                limit: 5,
            },
            { id: 'c', v: 1, type: 'price', items: [5], quote: 7, display: 'chart', range: 'league' },
        ]);
    });

    it('converts an old dashboard once: running it again changes nothing', () => {
        const once = upgradePanels([LEGACY_PANEL]);

        expect(upgradePanels(once)).toEqual(once);
    });

    it('ranks a table sorted by price, name or liquidity by price, and a 24 hour screener over 24 hours', () => {
        const [table] = upgradeBlock({ id: 't', type: 'table', v: 1, category: 'Currency', sort: 'liquidity' });
        const [screener] = upgradeBlock({ id: 's', type: 'screener', v: 1, windowHours: 20, minDivine: null });

        expect(table).toMatchObject({ rank: 'price', window: '24h', limit: 10 });
        expect(screener).toMatchObject({ rank: 'risers', window: '24h', minValue: 0, scope: { group: 'all' } });
    });

    it('drops an empty note, and leaves anything unreadable as it was to fail validation', () => {
        expect(upgradeBlock({ id: 'n', type: 'note', v: 1, markdown: '\n  \n' })).toEqual([]);
        expect(upgradeBlock({ id: 'x', type: 'pair', v: 1, a: 1 })).toEqual([{ id: 'x', type: 'pair', v: 1, a: 1 }]);
        expect(upgradeBlock(null)).toEqual([null]);
    });

    it('folds the last lines of a long note together so the panel stays within its cap', () => {
        const markdown = Array.from({ length: MAX_BLOCKS + 5 }, (_, index) => 'line ' + index).join('\n');
        const panel = { ...LEGACY_PANEL, blocks: [{ id: 'n', type: 'note', v: 1, markdown }] };
        const [upgraded] = PanelsSchema.parse(upgradePanels([panel]));

        expect(upgraded?.blocks).toHaveLength(MAX_BLOCKS);
        expect(upgraded?.blocks.map((block) => (block.type === 'text' ? block.markdown : '')).join('\n')).toBe(markdown);
    });

    it('gives a split line whose id is taken another one', () => {
        const panels = [
            { ...LEGACY_PANEL, id: 'a', blocks: [{ id: 'n', type: 'note', v: 1, markdown: 'one\ntwo' }] },
            { ...LEGACY_PANEL, id: 'b', blocks: [{ id: 'n-1', type: 'text', v: 1, markdown: 'mine' }] },
        ];

        expect(PanelsSchema.safeParse(upgradePanels(panels)).success).toBe(true);
    });
});
