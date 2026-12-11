import { describe, expect, it } from 'vitest';
import { filterPicker, isRuled, toLineShortcut, toPickerFilter, toPickerSelection } from './text-lines';

describe('line shortcuts', () => {
    it('turns "# " into a heading and "---" into a divider, and nothing else', () => {
        expect(toLineShortcut('# ')).toBe('heading');
        expect(toLineShortcut('## ')).toBe('heading');
        expect(toLineShortcut('---')).toBe('divider');
        expect(toLineShortcut('#')).toBeNull();
        expect(toLineShortcut('# Title')).toBeNull();
        expect(toLineShortcut('----')).toBeNull();
    });
});

describe('the block picker', () => {
    it('filters on what follows a leading slash, on one short line only', () => {
        expect(toPickerFilter('/')).toBe('');
        expect(toPickerFilter('/pri')).toBe('pri');
        expect(toPickerFilter('a/b')).toBeNull();
        expect(toPickerFilter('/a\nb')).toBeNull();
        expect(toPickerFilter('/' + 'x'.repeat(40))).toBeNull();
    });

    it('matches the start of a name or a keyword', () => {
        expect(filterPicker('').map((entry) => entry.type)).toEqual(['price', 'list', 'text', 'heading']);
        expect(filterPicker('LIST').map((entry) => entry.type)).toEqual(['list']);
        expect(filterPicker('li').map((entry) => entry.type)).toEqual(['list']);
        expect(filterPicker('ext').map((entry) => entry.type)).toEqual([]);
        expect(filterPicker('divider').map((entry) => entry.type)).toEqual(['heading']);
        expect(filterPicker('zzz')).toEqual([]);
    });

    it('moves through a grid of two columns and wraps', () => {
        expect(toPickerSelection('ArrowRight', 0, 4)).toBe(1);
        expect(toPickerSelection('ArrowDown', 1, 4)).toBe(3);
        expect(toPickerSelection('ArrowLeft', 0, 4)).toBe(3);
        expect(toPickerSelection('ArrowUp', 0, 4)).toBe(2);
        expect(toPickerSelection('Enter', 0, 4)).toBeUndefined();
        expect(toPickerSelection('ArrowDown', 0, 0)).toBeUndefined();
    });
});

describe('rules between blocks', () => {
    it('draws none at the top, around headings or between lines of text', () => {
        expect(isRuled(undefined, { type: 'price' })).toBe(false);
        expect(isRuled({ type: 'heading' }, { type: 'price' })).toBe(false);
        expect(isRuled({ type: 'price' }, { type: 'heading' })).toBe(false);
        expect(isRuled({ type: 'text' }, { type: 'text' })).toBe(false);
        expect(isRuled({ type: 'text' }, { type: 'list' })).toBe(true);
        expect(isRuled({ type: 'price' }, { type: 'price' })).toBe(true);
    });
});
