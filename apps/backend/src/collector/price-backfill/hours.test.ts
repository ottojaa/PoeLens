import { describe, expect, it } from 'vitest';
import { isBeforeCollected, toMissedHours, toPriceTime } from './hours.js';

const at = (time: string) => new Date(`2026-12-11T${time}:00Z`);

describe('the hours to fill', () => {
    it('start with the hour the league appeared in and end before the hour of the first collected price', () => {
        expect(toMissedHours(at('14:07'), at('18:02'))).toEqual({ from: at('14:00'), to: at('17:00') });

        // The last file is 16:00-17:00, stored at 17:00: the 18:00 hour already has the collected price.
        expect(toPriceTime(at('16:00'))).toEqual(at('17:00'));
        expect(isBeforeCollected(at('16:00'), at('18:02'))).toBe(true);
        expect(isBeforeCollected(at('17:00'), at('18:02'))).toBe(false);
    });

    it.each([
        ['14:07', '14:09'],
        ['14:58', '15:02'],
    ])('are none when collection began right away (seen %s, priced %s)', (seen, priced) => {
        const { from, to } = toMissedHours(at(seen), at(priced));

        expect(from >= to).toBe(true);
    });

    it('treat a time on the hour as the start of that hour', () => {
        expect(toMissedHours(at('14:00'), at('17:00'))).toEqual({ from: at('14:00'), to: at('16:00') });
    });
});
