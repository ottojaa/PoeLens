import type { ExchangeHistoryFeed, HourAnswer, Market } from '../collector/price-backfill/feed.js';
import { UNIT_ITEM_IDS } from '../collector/price-backfill/pricing.js';

const { divine, exalted, chaos } = UNIT_ITEM_IDS;

/** A market of `a` against `b` in which these many units of each changed hands. */
export function market(league: string, a: string, b: string, soldA: number, soldB: number): Market {
    return { league, market_id: `${a}|${b}`, market_pair: [a, b], volume_traded: { [a]: soldA, [b]: soldB }, highest_stock: { [a]: 5, [b]: 5 } } as Market;
}

/** The markets that set a league's rates: one divine is 400 exalted and 10 chaos. */
export function rateMarkets(league: string): Market[] {
    return [market(league, divine, exalted, 100, 40_000), market(league, chaos, divine, 1_000, 100)];
}

/** A stand-in for GGG's exchange history: tests say what each hour answers and read which hours were asked for. */
export class FakeExchangeHistory implements ExchangeHistoryFeed {
    readonly calls: string[] = [];

    constructor(public answer: (hour: Date) => HourAnswer | Market[]) {}

    urlOf(hour: Date): string {
        return 'https://example.test/' + hour.getTime() / 1_000;
    }

    async fetchHour(hour: Date, signal?: AbortSignal): Promise<HourAnswer> {
        signal?.throwIfAborted();
        this.calls.push(hour.toISOString());

        const answer = this.answer(hour);

        return Array.isArray(answer) ? { kind: 'file', markets: answer } : answer;
    }
}
