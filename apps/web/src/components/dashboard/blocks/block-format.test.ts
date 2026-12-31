import { BUILT_IN_CATEGORIES, type ListBlock } from '@poelens/shared';
import { describe, expect, it } from 'vitest';
import { toChartTitle, toListChips, toListTitle, toPairName } from './block-format';

const list: Omit<ListBlock, 'id' | 'type' | 'v' | 'limit'> = {
    name: undefined,
    scope: { categories: ['Ritual'] },
    rank: 'price',
    window: '24h',
    minListings: 0,
    minValue: 0,
    minValueUnit: 'divine',
    minChangePct: 0,
};

const categories = BUILT_IN_CATEGORIES.poe2;

describe('toListTitle', () => {
    it('names the scope and the ranking, with the window for a rise or fall', () => {
        expect(toListTitle(categories, list)).toBe('Ritual · by price');
        expect(toListTitle(categories, { ...list, rank: 'risers' })).toBe('Ritual · risers · 24 h');
        expect(toListTitle(categories, { ...list, scope: { group: 'uniques' }, rank: 'risers_and_fallers', window: '7d' })).toBe(
            'All uniques · risers and fallers · 7 days',
        );
    });

    it('is the block name when it has one', () => {
        expect(toListTitle(categories, { ...list, name: 'Omens' })).toBe('Omens');
    });
});

describe('toListChips', () => {
    it('shows only the filters that are on', () => {
        expect(toListChips(list)).toEqual([]);
        expect(toListChips({ ...list, minListings: 1200, minValue: 2.5, minValueUnit: 'exalted' })).toEqual(['1,200+ listings', '2.5+ ex']);
    });

    it('shows the move threshold for a rise or fall only', () => {
        expect(toListChips({ ...list, minChangePct: 10 })).toEqual([]);
        expect(toListChips({ ...list, rank: 'fallers', minChangePct: 10 })).toEqual(['10%+ move']);
    });
});

describe('pair and chart names', () => {
    const chaos = { name: 'Chaos Orb' };
    const vaal = { name: 'Vaal Orb' };

    it('reads "A in B"', () => {
        expect(toPairName(chaos, vaal)).toBe('Chaos Orb in Vaal Orb');
        expect(toChartTitle(chaos, vaal, '7d')).toBe('Chaos Orb in Vaal Orb · 7 days');
        expect(toChartTitle(chaos, null, 'league')).toBe('Chaos Orb · this league');
    });
});
