import { describe, expect, it } from 'vitest';
import { tradeStatic } from '../../testing/fake-ninja.js';
import { ParseError } from '../types.js';
import { isCategoryId, parseTradeGroups, toDiscoveredLabel } from './trade-groups.js';

describe('parseTradeGroups', () => {
    it('reads each group with its label and item names, leaving separators out', () => {
        const body = tradeStatic([
            { id: 'Echoes', label: 'Echoes & Omens', items: ['Loud Echo', 'Faint Echo'] },
            { id: 'Misc', label: null, items: [] },
        ]).toString('utf8');

        expect(parseTradeGroups(body)).toEqual([
            { id: 'Echoes', label: 'Echoes & Omens', items: ['Loud Echo', 'Faint Echo'] },
            { id: 'Misc', label: null, items: [] },
        ]);
    });

    it.each(['<html>', '{}', '{"result":{}}', '{"result":[{"id":1,"entries":[]}]}'])('refuses %s', (body) => {
        expect(() => parseTradeGroups(body)).toThrow(ParseError);
    });
});

describe('isCategoryId', () => {
    it('takes a plain name and nothing that could reach into a URL', () => {
        expect(['Echoes', 'UncutGems', 'Tier2Maps'].every(isCategoryId)).toBe(true);
        expect(['', 'A', 'echoes', 'Echoes&league=x', '../Echoes', 'Two Words', 'Echoes\n', 'E'.repeat(41)].some(isCategoryId)).toBe(false);
    });
});

describe('toDiscoveredLabel', () => {
    it("is GGG's label, else the id in words", () => {
        expect(toDiscoveredLabel({ id: 'Echoes', label: 'Echoes & Omens' })).toBe('Echoes & Omens');
        expect(toDiscoveredLabel({ id: 'SoulCores', label: null })).toBe('Soul cores');
        expect(toDiscoveredLabel({ id: 'Waystones', label: null })).toBe('Waystones');
    });
});
