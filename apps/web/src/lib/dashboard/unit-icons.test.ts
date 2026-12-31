import type { PriceRow } from '@poelens/shared';
import { describe, expect, it } from 'vitest';
import { toReadyIcons, toUnitIcons } from './unit-icons';

const DIVINE = 'https://pictures.test/divine.webp';
const EXALTED = 'https://pictures.test/exalted.webp';
const CHAOS = 'https://pictures.test/chaos.webp';

function row(name: string, icon: string | null): PriceRow {
    return {
        item: { id: 1, name, baseType: null, category: 'Currency', icon },
        price: 1,
        unit: 'exalted',
        prices: { divine: 1, exalted: 1, chaos: 1 },
        asOf: '2026-01-01T00:00:00.000Z',
        liquidity: null,
        lowConfidence: false,
        change: { h1: null, h24: null, d7: null },
    };
}

describe('toUnitIcons', () => {
    it("finds each unit's own orb, not one with a longer name", () => {
        const rows = [
            row('Perfect Chaos Orb', 'https://pictures.test/perfect-chaos.webp'),
            row('Chaos Orb', CHAOS),
            row('Greater Exalted Orb', 'https://pictures.test/greater-exalted.webp'),
            row('Exalted Orb', EXALTED),
            row('Divine Orb', DIVINE),
        ];

        expect(toUnitIcons(rows)).toEqual({ divine: DIVINE, exalted: EXALTED, chaos: CHAOS });
    });

    it('leaves out a unit whose orb is not listed or has no picture', () => {
        expect(toUnitIcons([row('Divine Orb', DIVINE), row('Chaos Orb', null)])).toEqual({ divine: DIVINE });
    });

    it('is empty when the category has no rows', () => {
        expect(toUnitIcons([])).toEqual({});
    });
});

describe('toReadyIcons', () => {
    const icons = { divine: DIVINE, exalted: EXALTED };

    it('has no picture before any has loaded, so every unit shows its letter', () => {
        expect(toReadyIcons(icons, new Set())).toEqual({});
    });

    it('leaves out only the picture that has not loaded', () => {
        expect(toReadyIcons(icons, new Set([DIVINE]))).toEqual({ divine: DIVINE });
    });
});
