import { describe, expect, it } from 'vitest';
import { pickTraded, toCandidates } from './item-ids.js';

const base = (metadata_id: string, name: string) => ({ metadata_id, name });

describe('toCandidates', () => {
    it('matches by exact name, keeping every id a name has', () => {
        const ids = toCandidates(
            [
                { id: 1, name: 'Amber Sap' },
                { id: 2, name: 'Clay Shard' },
                { id: 3, name: 'Unknown Thing' },
            ],
            [base('Currency/Sap', 'Amber Sap'), base('Quest/Sap', 'Amber Sap'), base('Currency/Shard', 'Clay Shard'), base('Currency/shard2', 'clay shard')],
        );

        expect(Object.fromEntries(ids)).toEqual({ 1: ['Currency/Sap', 'Quest/Sap'], 2: ['Currency/Shard'], 3: [] });
    });

    it('gives two of our items with one name no id', () => {
        const items = [
            { id: 1, name: 'Amber Sap' },
            { id: 2, name: 'Amber Sap' },
        ];

        expect([...toCandidates(items, [base('Currency/Sap', 'Amber Sap')]).values()]).toEqual([[], []]);
    });
});

describe('pickTraded', () => {
    it('takes the one id that trades, and never guesses between two', () => {
        expect(pickTraded(['a'], new Set())).toBe('a');
        expect(pickTraded(['a', 'quest'], new Set(['a', 'z']))).toBe('a');
        expect(pickTraded(['a', 'quest'], new Set(['z']))).toBeNull();
        expect(pickTraded(['a', 'b'], new Set(['a', 'b']))).toBe('ambiguous');
        expect(pickTraded([], new Set(['a']))).toBeNull();
    });
});
