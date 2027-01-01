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
            {
                id: 'Echoes',
                label: 'Echoes & Omens',
                items: ['Loud Echo', 'Faint Echo'],
                pictures: [
                    { name: 'Loud Echo', url: 'https://web.poecdn.com/gen/image/made-up/loud-echo.png' },
                    { name: 'Faint Echo', url: 'https://web.poecdn.com/gen/image/made-up/faint-echo.png' },
                ],
            },
            { id: 'Misc', label: null, items: [], pictures: [] },
        ]);
    });

    it.each([
        ['no picture', undefined],
        ['null', null],
        ['an empty one', ''],
        ['one that is not text', { url: '/gen/image/a.png' }],
        ['a full address', 'https://elsewhere.test/a.png'],
        ['a protocol-relative address', '//elsewhere.test/a.png'],
        ['a relative path', 'gen/image/a.png'],
    ])('costs an entry with %s only its picture', (_, image) => {
        const body = tradeStatic([{ id: 'Echoes', items: ['Loud Echo', 'Faint Echo'], images: { 'Loud Echo': image } }]).toString('utf8');
        const [group] = parseTradeGroups(body);

        expect(group?.items).toEqual(['Loud Echo', 'Faint Echo']);
        expect(group?.pictures.map((picture) => picture.name)).toEqual(['Faint Echo']);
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
