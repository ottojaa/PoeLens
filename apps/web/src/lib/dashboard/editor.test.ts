import { MAX_BLOCKS, type Panel } from '@poelens/shared';
import { describe, expect, it } from 'vitest';
import { draftReducer, findBlock, isDirty, toSaved, type Draft } from './editor';
import { newHeadingBlock, newListBlock, newPanel, newPriceBlock, newTextBlock, toListBlock } from './new-blocks';

function panel(id: string, y: number, extra: Partial<Panel> = {}): Panel {
    return { id, title: id, x: 0, y, w: 6, h: 4, hideOnPhone: false, unit: null, blocks: [], ...extra };
}

const draft: Draft = { name: 'Trading', panels: [panel('a', 0), panel('b', 4)] };

const idsOf = (state: Draft, index: number) => state.panels[index]?.blocks.map((block) => block.id);

describe('draftReducer', () => {
    it('leaves the previous draft untouched', () => {
        const next = draftReducer(draft, { type: 'patchPanel', id: 'a', patch: { title: 'Rates' } });

        expect(next.panels[0]?.title).toBe('Rates');
        expect(draft.panels[0]?.title).toBe('a');
        expect(next.panels[1]).toBe(draft.panels[1]);
    });

    it('adds a blank, untitled panel below the others and floats the rest up when one is removed', () => {
        const added = draftReducer(draft, { type: 'addPanel', panel: newPanel(draft.panels)! });
        const removed = draftReducer(added, { type: 'removePanel', id: 'a' });

        expect(added.panels).toHaveLength(3);
        expect(added.panels[2]).toMatchObject({ y: 8, title: '', blocks: [] });
        expect(removed.panels.find((candidate) => candidate.id === 'b')?.y).toBe(0);
    });

    it('inserts, patches and removes blocks', () => {
        const price = newPriceBlock([1, 2]);
        const heading = newHeadingBlock();
        let state = draftReducer(draft, { type: 'insertBlocks', panelId: 'a', index: 0, blocks: [price] });

        state = draftReducer(state, { type: 'insertBlocks', panelId: 'a', index: 0, blocks: [heading] });
        state = draftReducer(state, { type: 'patchBlock', blockId: heading.id, patch: { text: 'Links' } });

        expect(idsOf(state, 0)).toEqual([heading.id, price.id]);
        expect(state.panels[0]?.blocks[0]).toMatchObject({ type: 'heading', text: 'Links' });

        state = draftReducer(state, { type: 'removeBlock', blockId: price.id });

        expect(state.panels[0]?.blocks).toHaveLength(1);
    });

    it('replaces a "/" line with the block picked, in its place', () => {
        const [above, slash, below] = [newTextBlock('a'), newTextBlock('/pri'), newTextBlock('b')];
        const price = newPriceBlock([7]);
        const start = draftReducer(draft, { type: 'insertBlocks', panelId: 'a', index: 0, blocks: [above, slash, below] });
        const state = draftReducer(start, { type: 'replaceBlock', blockId: slash.id, blocks: [price] });

        expect(idsOf(state, 0)).toEqual([above.id, price.id, below.id]);
    });

    it('moves a block within its panel, both ways', () => {
        const blocks = [newTextBlock('1'), newTextBlock('2'), newTextBlock('3')];
        const start = draftReducer(draft, { type: 'insertBlocks', panelId: 'a', index: 0, blocks });
        const down = draftReducer(start, { type: 'moveBlock', blockId: blocks[0]!.id, panelId: 'a', index: 2 });
        const up = draftReducer(start, { type: 'moveBlock', blockId: blocks[2]!.id, panelId: 'a', index: 0 });

        expect(idsOf(down, 0)).toEqual([blocks[1]!.id, blocks[0]!.id, blocks[2]!.id]);
        expect(idsOf(up, 0)).toEqual([blocks[2]!.id, blocks[0]!.id, blocks[1]!.id]);
    });

    it('moves a block to another panel, unless that panel is full', () => {
        const list = newListBlock();
        const start = draftReducer(draft, { type: 'insertBlocks', panelId: 'a', index: 0, blocks: [list] });
        const moved = draftReducer(start, { type: 'moveBlock', blockId: list.id, panelId: 'b', index: 0 });
        const full = draftReducer(start, {
            type: 'layout',
            panels: [start.panels[0]!, panel('b', 4, { blocks: Array.from({ length: MAX_BLOCKS }, () => newTextBlock('x')) })],
        });

        expect(findBlock(moved.panels, list.id)?.panel.id).toBe('b');
        expect(moved.panels[0]?.blocks).toHaveLength(0);
        expect(findBlock(draftReducer(full, { type: 'moveBlock', blockId: list.id, panelId: 'b', index: 0 }).panels, list.id)?.panel.id).toBe('a');
    });

    it('joins a line onto the line of text above it, and nothing else', () => {
        const [first, second] = [newTextBlock('Buy '), newTextBlock('low')];
        const heading = newHeadingBlock('Notes');
        const start = draftReducer(draft, { type: 'insertBlocks', panelId: 'a', index: 0, blocks: [heading, first, second] });
        const joined = draftReducer(start, { type: 'mergeUp', blockId: second.id });

        expect(joined.panels[0]?.blocks).toEqual([heading, { ...first, markdown: 'Buy low' }]);
        expect(draftReducer(start, { type: 'mergeUp', blockId: first.id })).toBe(start);
    });

    it("fills a panel's title and blocks at once, and puts them back the same way", () => {
        const before = draftReducer(draft, { type: 'insertBlocks', panelId: 'a', index: 0, blocks: [newTextBlock('mine')] });
        const kept = { title: before.panels[0]!.title, blocks: before.panels[0]!.blocks };
        const built = draftReducer(before, { type: 'fillPanel', id: 'a', content: { title: 'Ratios', blocks: [newPriceBlock([1])] } });

        expect(built.panels[0]).toMatchObject({ title: 'Ratios', blocks: [{ type: 'price', items: [1] }], y: 0 });
        expect(built.panels[1]).toBe(before.panels[1]);
        expect(draftReducer(built, { type: 'fillPanel', id: 'a', content: kept }).panels[0]).toEqual(before.panels[0]);
    });

    it(`refuses a block past ${MAX_BLOCKS}`, () => {
        let state = draft;

        for (let index = 0; index <= MAX_BLOCKS; index += 1)
            state = draftReducer(state, { type: 'insertBlocks', panelId: 'a', index: 0, blocks: [newHeadingBlock()] });

        expect(state.panels[0]?.blocks).toHaveLength(MAX_BLOCKS);
    });
});

describe('saving a draft', () => {
    it('drops empty lines of text', () => {
        const blocks = [newTextBlock(''), newTextBlock('keep'), newTextBlock('   '), newHeadingBlock('')];
        const state = draftReducer(draft, { type: 'insertBlocks', panelId: 'a', index: 0, blocks });

        expect(toSaved(state).panels[0]?.blocks.map((block) => block.id)).toEqual([blocks[1]!.id, blocks[3]!.id]);
    });

    it('is not dirty for an empty line alone, and is for a rename', () => {
        const withBlank = draftReducer(draft, { type: 'insertBlocks', panelId: 'a', index: 0, blocks: [newTextBlock('')] });

        expect(isDirty(draft, draft)).toBe(false);
        expect(isDirty(withBlank, draft)).toBe(false);
        expect(isDirty(draftReducer(draft, { type: 'rename', name: 'Crafting' }), draft)).toBe(true);
    });
});

describe('the new block constructors', () => {
    it('build blocks at their defaults', () => {
        expect(newPriceBlock([3, 4])).toMatchObject({ type: 'price', items: [3, 4], quote: null, display: 'row', range: '7d' });
        expect(newListBlock()).toMatchObject({ type: 'list', scope: { group: 'all' }, rank: 'price', window: '24h', limit: 5 });
    });
});

describe('toListBlock', () => {
    it('ranks by price unless the view sorts by a change, high first for risers and low first for fallers', () => {
        expect(toListBlock('Currency', { sort: 'price', dir: 'asc', min: 15 })).toMatchObject({
            type: 'list',
            scope: { categories: ['Currency'] },
            rank: 'price',
            minListings: 15,
            limit: 20,
        });
        expect(toListBlock('Currency', { sort: 'd7', dir: 'desc', min: 0 })).toMatchObject({ rank: 'risers', window: '7d' });
        expect(toListBlock('Currency', { sort: 'h1', dir: 'asc', min: 0 })).toMatchObject({ rank: 'fallers', window: '1h' });
    });
});
