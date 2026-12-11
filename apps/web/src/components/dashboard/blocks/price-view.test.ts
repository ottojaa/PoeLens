import type { PriceEntry } from '@poelens/shared';
import { describe, expect, it } from 'vitest';
import { toPriceView } from './price-view';

const chaos = { id: 1, name: 'Chaos Orb', baseType: null, category: 'Currency', icon: null };
const vaal = { id: 2, name: 'Vaal Orb', baseType: null, category: 'Currency', icon: null };

const item: PriceEntry = { kind: 'item', item: chaos, row: null };
const pair: PriceEntry = { kind: 'pair', a: chaos, b: vaal, price: 0.25, h24: 1, sparkline: [], lowConfidence: false, asOf: null };
const chart: PriceEntry = { kind: 'chart', item: chaos, quote: vaal, unit: null, points: [] };

describe('toPriceView', () => {
    it('draws an item in the panel unit as the block asks', () => {
        expect(toPriceView('row', item)).toBe('item-row');
        expect(toPriceView('card', item)).toBe('item-card');
    });

    it('draws an item priced in another item as the block asks', () => {
        expect(toPriceView('row', pair)).toBe('pair-row');
        expect(toPriceView('card', pair)).toBe('pair-card');
    });

    it('draws a chart, priced in an item or not, as a chart', () => {
        expect(toPriceView('chart', chart)).toBe('chart');
        expect(toPriceView('chart', { ...chart, quote: null, unit: 'divine' })).toBe('chart');
    });
});
