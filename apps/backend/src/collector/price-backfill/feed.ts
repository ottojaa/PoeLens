import type { Game } from '@poelens/shared';
import { z } from 'zod';
import type { Fetcher, FetchResult } from '../http.js';

/** The `source` of backfilled price rows and of the archive rows behind them. */
export const EXCHANGE_HISTORY_SOURCE = 'ggg.currency-exchange';

/** GGG's documented public API ("Currency Exchange" in their developer docs): one file per hour with every league's trades. */
export const EXCHANGE_HISTORY_URL = 'https://web.poecdn.com/api/currency-exchange';

/** The waits after a refused or failed request, when the answer names none. One more request follows each. */
export const RETRY_WAITS_MS = [60_000, 5 * 60_000, 15 * 60_000];

/** The longest `Retry-After` obeyed as sent. */
const MAX_RETRY_AFTER_MS = 24 * 60 * 60_000;

/** The parts the price rule reads. The other fields are kept as they came, for the archive. */
const MarketSchema = z
    .object({
        league: z.string(),
        market_pair: z.tuple([z.string(), z.string()]),
        /** Units of each side that changed hands in the hour, by item id. */
        volume_traded: z.record(z.string(), z.number().nonnegative()),
    })
    .passthrough();

const FileSchema = z.object({ markets: z.array(MarketSchema) });

/** One pair of items traded against each other in one league during the hour. */
export type Market = z.infer<typeof MarketSchema>;

/**
 * - `file`: the hour's trades.
 * - `missing`: there is no file for the hour.
 * - `failed`: no usable answer. `refused` when the server turned us away (429 or 403) to the end.
 */
export type HourAnswer = { kind: 'file'; markets: Market[] } | { kind: 'missing' } | { kind: 'failed'; reason: string; refused: boolean };

export interface ExchangeHistoryFeed {
    urlOf(hour: Date): string;
    /** The trades between `hour` and an hour later. Throws only when `signal` aborts. */
    fetchHour(hour: Date, signal?: AbortSignal): Promise<HourAnswer>;
}

export interface FeedOptions {
    game: Game;
    fetcher: Fetcher;
    sleep: (ms: number) => Promise<void>;
    baseUrl?: string;
    now?: () => number;
}

/** `Retry-After` is a number of seconds or an HTTP date. Null when absent or unreadable. */
export function toRetryAfterMs(header: string | null | undefined, now: number): number | null {
    if (!header?.trim()) return null;

    const seconds = Number(header);
    const ms = Number.isNaN(seconds) ? Date.parse(header) - now : seconds * 1_000;

    return Number.isNaN(ms) ? null : Math.min(Math.max(ms, 0), MAX_RETRY_AFTER_MS);
}

function parseFile(body: Buffer): HourAnswer {
    try {
        const parsed = FileSchema.safeParse(JSON.parse(body.toString('utf8')));

        if (parsed.success) return { kind: 'file', markets: parsed.data.markets };

        const [issue] = parsed.error.issues;

        return { kind: 'failed', reason: `Unexpected file: ${issue?.path.join('.')} ${issue?.message}`, refused: false };
    } catch {
        return { kind: 'failed', reason: 'File is not JSON', refused: false };
    }
}

const isRefusal = (status: number): boolean => status === 429 || status === 403;

export function createExchangeHistoryFeed(options: FeedOptions): ExchangeHistoryFeed {
    const { fetcher, sleep } = options;
    const now = options.now ?? Date.now;
    const urlOf = (hour: Date) => `${options.baseUrl ?? EXCHANGE_HISTORY_URL}/${options.game}/${hour.getTime() / 1_000}`;

    /** A request that got no answer at all reads as status 0. */
    async function send(url: string, signal?: AbortSignal): Promise<FetchResult & { error?: string }> {
        try {
            return await fetcher.get(url, null, signal);
        } catch (error) {
            signal?.throwIfAborted();

            return { status: 0, etag: null, body: Buffer.alloc(0), error: error instanceof Error ? error.message : String(error) };
        }
    }

    return {
        urlOf,
        async fetchHour(hour, signal) {
            for (let attempt = 0; ; attempt += 1) {
                const response = await send(urlOf(hour), signal);

                if (response.status === 200) return parseFile(response.body);

                if (response.status === 404) return { kind: 'missing' };

                const refused = isRefusal(response.status);
                const wait = RETRY_WAITS_MS[attempt];
                const mayPass = refused || response.status === 0 || response.status >= 500;

                if (!mayPass || wait === undefined) {
                    return { kind: 'failed', reason: response.error ? 'Request failed: ' + response.error : 'Unexpected status: ' + response.status, refused };
                }

                await sleep(toRetryAfterMs(response.retryAfter, now()) ?? wait);
            }
        },
    };
}
