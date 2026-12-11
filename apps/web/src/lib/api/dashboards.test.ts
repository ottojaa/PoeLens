import { ListBlockSchema, type Panel, type PriceBlock } from '@poelens/shared';
import { describe, expect, it } from 'vitest';
import { toDataBody, toDataKey } from './dashboards';

const scope = { game: 'poe2', league: 'current', unit: 'auto' } as const;

function panel(overrides: Partial<Panel> = {}): Panel {
    return {
        id: 'p1',
        title: 'Rates',
        x: 0,
        y: 0,
        w: 6,
        h: 8,
        hideOnPhone: false,
        unit: null,
        blocks: [
            { id: 'b1', type: 'price', v: 1, items: [10], quote: null, display: 'row', range: '7d' },
            { id: 'b2', type: 'price', v: 1, items: [10], quote: 11, display: 'row', range: '7d' },
            { id: 'b3', type: 'text', v: 1, markdown: 'hello' },
        ],
        ...overrides,
    };
}

const keyOf = (panels: Panel[], unit: 'auto' | 'divine' = 'auto') => JSON.stringify(toDataKey(toDataBody({ ...scope, unit }, panels)));

describe('dashboard data key', () => {
    it('ignores text, labels, rows or cards, titles, positions and sizes', () => {
        const base = keyOf([panel()]);
        const edited = panel({
            title: 'Renamed',
            x: 3,
            y: 5,
            w: 9,
            h: 12,
            blocks: [
                { id: 'b1', type: 'price', v: 1, items: [10], quote: null, display: 'card', range: '30d', name: 'My orb' },
                { id: 'b2', type: 'price', v: 1, items: [10], quote: 11, display: 'row', range: '7d', name: 'My pair' },
                { id: 'b3', type: 'text', v: 1, markdown: 'something else entirely' },
            ],
        });

        expect(keyOf([edited])).toBe(base);
    });

    it('ignores the order of blocks and panels', () => {
        const other = panel({ id: 'p2', blocks: [{ id: 'b9', type: 'price', v: 1, items: [12], quote: null, display: 'card', range: '7d' }] });
        const reversed = panel({ blocks: [...panel().blocks].reverse() });

        expect(keyOf([reversed, other])).toBe(keyOf([panel(), other]));
        expect(keyOf([other, panel()])).toBe(keyOf([panel(), other]));
    });

    it('changes with the header unit, a panel unit, an item and the league', () => {
        const base = keyOf([panel()]);

        expect(keyOf([panel()], 'divine')).not.toBe(base);
        expect(keyOf([panel({ unit: 'chaos' })])).not.toBe(base);
        expect(keyOf([panel({ blocks: [{ id: 'b1', type: 'price', v: 1, items: [99], quote: null, display: 'row', range: '7d' }] })])).not.toBe(base);
        expect(JSON.stringify(toDataKey(toDataBody({ ...scope, league: 'Standard' }, [panel()])))).not.toBe(base);
    });
});

describe('dashboard data key of the data blocks', () => {
    it("ignores a block's label, and changes with what it asks for", () => {
        const list = ListBlockSchema.parse({ id: 'l', type: 'list', v: 1, scope: { categories: ['Currency'] } });
        const chart: PriceBlock = { id: 'c', type: 'price', v: 1, items: [10], quote: null, display: 'chart', range: '7d' };
        const base = keyOf([panel({ blocks: [list, chart] })]);

        expect(
            keyOf([
                panel({
                    blocks: [
                        { ...list, name: 'Mine' },
                        { ...chart, name: 'Mine' },
                    ],
                }),
            ]),
        ).toBe(base);
        expect(keyOf([panel({ blocks: [{ ...list, rank: 'risers' }, chart] })])).not.toBe(base);
        expect(keyOf([panel({ blocks: [{ ...list, limit: 11 }, chart] })])).not.toBe(base);
        expect(keyOf([panel({ blocks: [list, { ...chart, range: '30d' }] })])).not.toBe(base);
    });
});
