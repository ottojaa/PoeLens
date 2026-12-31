import { describe, expect, it } from 'vitest';
import { market, rateMarkets } from '../../testing/fake-exchange-history.js';
import { marketsOf, priceItem, toLeagueTrades, UNIT_ITEM_IDS } from './pricing.js';

const { divine, exalted, chaos } = UNIT_ITEM_IDS;
const ITEM = 'Metadata/Items/Fixture/Thing';
const L = 'Fixture League';

const price = (...markets: ReturnType<typeof market>[]) => priceItem(toLeagueTrades([...rateMarkets(L), ...markets]), ITEM);

describe('priceItem', () => {
    it('is the volume-weighted rate, in all three units by the same hour of rates', () => {
        const result = price(market(L, ITEM, divine, 4, 26));

        expect(result).toMatchObject({ divine: 6.5, exalted: 2_600, chaos: 65, volume: 26, lowConfidence: false });
    });

    it('takes the market with the most value traded and ignores a thin one-for-one swap', () => {
        const busy = market(L, exalted, ITEM, 80_000, 4);
        const result = price(market(L, ITEM, divine, 1, 1), busy);

        // 80,000 exalted for 4 is 20,000 each: 50 divine, 200 divine traded.
        expect(result).toMatchObject({ divine: 50, exalted: 20_000, chaos: 500, volume: 200 });
        expect(result?.market).toBe(busy);
    });

    it('compares value, not units: 300 exalted is less than 2 divine', () => {
        expect(price(market(L, ITEM, exalted, 1, 300), market(L, ITEM, divine, 1, 2))?.divine).toBe(2);
    });

    it('has no price when nothing traded, or one side of the market is zero', () => {
        expect(price()).toBeNull();
        expect(price(market(L, ITEM, divine, 0, 0))).toBeNull();
        expect(price(market(L, ITEM, divine, 0, 5))).toBeNull();
        expect(price(market(L, ITEM, divine, 5, 0))).toBeNull();
        expect(price(market(L, ITEM, 'Metadata/Items/Fixture/Other', 5, 5))).toBeNull();
    });

    it.each([
        ['exalted', [market(L, chaos, divine, 1_000, 100)]],
        ['chaos', [market(L, divine, exalted, 100, 40_000)]],
        ['exalted (zero volume)', [market(L, divine, exalted, 0, 0), market(L, chaos, divine, 1_000, 100)]],
    ])('has no price in an hour without a divine rate for %s', (_name, rates) => {
        expect(priceItem(toLeagueTrades([...rates, market(L, ITEM, divine, 1, 6)]), ITEM)).toBeNull();
    });

    it('prices the units by the rates, so each is worth one of itself', () => {
        // The exalted/chaos market is the busiest one exalted has, and disagrees with the divine rates.
        const trades = toLeagueTrades([...rateMarkets(L), market(L, exalted, chaos, 1_000_000, 30_000)]);

        expect(priceItem(trades, divine)).toMatchObject({ divine: 1, exalted: 400, chaos: 10 });
        expect(priceItem(trades, exalted)).toMatchObject({ divine: 1 / 400, exalted: 1, chaos: 10 / 400 });
        expect(priceItem(trades, chaos)).toMatchObject({ divine: 0.1, exalted: 40, chaos: 1 });
    });

    it('is low confidence under one traded unit, like a live price', () => {
        expect(price(market(L, ITEM, divine, 0.5, 3))?.lowConfidence).toBe(true);
        expect(price(market(L, ITEM, divine, 1, 6))?.lowConfidence).toBe(false);
    });
});

it('marketsOf gives every market a price could come from, busy or not', () => {
    const markets = [market(L, ITEM, divine, 1, 1), market(L, exalted, ITEM, 900, 1), market(L, ITEM, 'Metadata/Items/Fixture/Other', 5, 5)];

    expect(marketsOf(toLeagueTrades(markets), ITEM)).toEqual(markets.slice(0, 2));
});
