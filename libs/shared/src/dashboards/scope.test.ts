import { describe, expect, it } from 'vitest';
import { BUILT_IN_CATEGORIES } from '../domain/categories.js';
import { findUnknownCategories, toScopeCategories, toScopeLabel } from './scope.js';

const categories = BUILT_IN_CATEGORIES.poe2;

describe('toScopeCategories', () => {
    it('covers every category for all, and one group for a group', () => {
        const all = toScopeCategories(categories, { group: 'all' });
        const uniques = toScopeCategories(categories, { group: 'uniques' });
        const economy = toScopeCategories(categories, { group: 'economy' });

        expect(uniques).toContain('UniqueArmours');
        expect(uniques).not.toContain('Currency');
        expect(economy).toContain('Currency');
        expect(economy).not.toContain('UniqueArmours');
        expect([...economy, ...uniques].sort()).toEqual([...all].sort());
    });

    it("keeps the game's order for a list, and leaves out a category the game does not have", () => {
        expect(toScopeCategories(categories, { categories: ['UniqueWeapons', 'Currency', 'Nope'] })).toEqual(['Currency', 'UniqueWeapons']);
    });
});

describe('findUnknownCategories', () => {
    it('names the ids of a list the game has no category for', () => {
        expect(findUnknownCategories(categories, { categories: ['Currency', 'Nope'] })).toEqual(['Nope']);
        expect(findUnknownCategories(categories, { group: 'uniques' })).toEqual([]);
    });
});

describe('toScopeLabel', () => {
    it('reads a group in words and a list by its labels', () => {
        expect(toScopeLabel(categories, { group: 'uniques' })).toBe('all uniques');
        expect(toScopeLabel(categories, { categories: ['UniqueArmours', 'Currency'] })).toBe('Unique armour, Currency');
    });
});
