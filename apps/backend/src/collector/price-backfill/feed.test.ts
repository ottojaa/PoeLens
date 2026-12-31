import { describe, expect, it } from 'vitest';
import { createFetcher } from '../http.js';
import { createExchangeHistoryFeed, RETRY_WAITS_MS, toRetryAfterMs } from './feed.js';

const HOUR = new Date('2026-12-11T14:00:00Z');
const NOW = Date.parse('2026-12-31T12:00:00Z');
const FILE = {
    next_change_id: 1,
    markets: [{ league: 'L', market_id: 'a|b', market_pair: ['a', 'b'], volume_traded: { a: 1, b: 199 }, lowest_stock: { a: 3 } }],
};

const answer = (status: number, body: unknown = '', headers: Record<string, string> = {}) =>
    new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });

/** The feed over the real fetcher, on a fake network and clock. */
function setup(responses: (Response | Error)[], abort = new AbortController()) {
    const urls: string[] = [];
    const sleeps: number[] = [];
    let clock = NOW;

    const sleep = async (ms: number) => {
        sleeps.push(ms);
        clock += ms;
    };

    const fetchImpl = async (url: string | URL | Request) => {
        urls.push(String(url));

        const next = responses.shift();

        if (!next || next instanceof Error) throw next ?? new Error('Unexpected request');

        return next;
    };

    const now = () => clock;
    const fetcher = createFetcher({ userAgent: 'test', gapMs: 5_000, sleep, now, fetchImpl: fetchImpl as unknown as typeof fetch });

    return { feed: createExchangeHistoryFeed({ game: 'poe2', fetcher, sleep, now }), urls, sleeps, abort };
}

describe('the exchange history feed', () => {
    it('asks for the hour by its unix time and keeps every field of a market', async () => {
        const { feed, urls } = setup([answer(200, FILE)]);

        expect(await feed.fetchHour(HOUR)).toEqual({ kind: 'file', markets: FILE.markets });
        expect(urls).toEqual([`https://web.poecdn.com/api/currency-exchange/poe2/${Date.UTC(2026, 11, 11, 14) / 1_000}`]);
    });

    it('waits five seconds between files', async () => {
        const { feed, sleeps } = setup([answer(200, FILE), answer(200, FILE)]);

        await feed.fetchHour(HOUR);
        await feed.fetchHour(HOUR);

        expect(sleeps).toEqual([5_000]);
    });

    it('answers missing for a 404, without asking again', async () => {
        const { feed, urls } = setup([answer(404)]);

        expect(await feed.fetchHour(HOUR)).toEqual({ kind: 'missing' });
        expect(urls).toHaveLength(1);
    });

    it('waits as long as a 429 asks, then asks for the same hour again', async () => {
        const { feed, sleeps, urls } = setup([answer(429, '', { 'retry-after': '90' }), answer(200, FILE)]);

        expect((await feed.fetchHour(HOUR)).kind).toBe('file');
        expect(sleeps).toEqual([90_000]);
        expect(new Set(urls).size).toBe(1);
    });

    it.each([
        [429, true],
        [403, true],
        [503, false],
    ])('backs off longer each time on %i, then gives the hour up', async (status, refused) => {
        const { feed, sleeps, urls } = setup(Array.from({ length: 4 }, () => answer(status)));

        expect(await feed.fetchHour(HOUR)).toEqual({ kind: 'failed', reason: 'Unexpected status: ' + status, refused });
        expect(sleeps).toEqual(RETRY_WAITS_MS);
        expect(urls).toHaveLength(4);
    });

    it('retries a request that got no answer', async () => {
        const { feed } = setup([new Error('socket hang up'), answer(200, FILE)]);

        expect((await feed.fetchHour(HOUR)).kind).toBe('file');
    });

    it('fails an unreadable or changed file at once: asking again would give the same', async () => {
        const { feed, sleeps } = setup([answer(200, '<html>'), answer(200, { markets: [{ league: 'L' }] }), answer(400)]);

        expect(await feed.fetchHour(HOUR)).toEqual({ kind: 'failed', reason: 'File is not JSON', refused: false });
        expect(await feed.fetchHour(HOUR)).toMatchObject({ kind: 'failed', reason: expect.stringMatching(/^Unexpected file: markets\.0/) });
        expect(await feed.fetchHour(HOUR)).toMatchObject({ kind: 'failed', reason: 'Unexpected status: 400' });
        expect(sleeps).toEqual([5_000, 5_000]);
    });

    it('throws when it is stopped mid-request instead of counting the hour as failed', async () => {
        const { feed, abort } = setup([new Error('aborted')]);

        abort.abort();

        await expect(feed.fetchHour(HOUR, abort.signal)).rejects.toThrow();
    });
});

it('toRetryAfterMs reads seconds and dates, caps a day, and ignores nonsense', () => {
    expect(toRetryAfterMs('120', NOW)).toBe(120_000);
    expect(toRetryAfterMs(new Date(NOW + 30_000).toUTCString(), NOW)).toBe(30_000);
    expect(toRetryAfterMs(new Date(NOW - 30_000).toUTCString(), NOW)).toBe(0);
    expect(toRetryAfterMs('99999999', NOW)).toBe(24 * 60 * 60_000);
    expect(toRetryAfterMs('soon', NOW)).toBeNull();
    expect(toRetryAfterMs(null, NOW)).toBeNull();
});
