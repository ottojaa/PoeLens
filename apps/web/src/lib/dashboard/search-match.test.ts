import { describe, expect, it } from 'vitest';
import { toMatchParts } from './search-match';

describe('toMatchParts', () => {
    it('cuts the name around the first match, keeping its own case', () => {
        expect(toMatchParts('Divine Orb', 'div')).toEqual({ before: '', match: 'Div', after: 'ine Orb' });
        expect(toMatchParts('Orb of Annulment', ' ANNUL ')).toEqual({ before: 'Orb of ', match: 'Annul', after: 'ment' });
        expect(toMatchParts('Omen of Greater Exaltation', 'o')).toEqual({ before: '', match: 'O', after: 'men of Greater Exaltation' });
    });

    it('answers null when nothing is typed or the search matched only loosely', () => {
        expect(toMatchParts('Divine Orb', '')).toBeNull();
        expect(toMatchParts('Divine Orb', '   ')).toBeNull();
        expect(toMatchParts('Divine Orb', 'divne')).toBeNull();
    });
});
