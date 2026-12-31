import { setTimeout as delay } from 'node:timers/promises';
import type { Game } from '@poelens/shared';
import type { Kysely } from 'kysely';
import { Pool } from 'pg';
import { env } from '../../config/env.js';
import type { Database } from '../../db/schema.js';
import { createFetcher } from '../http.js';
import { toUserAgent } from '../index.js';
import { startLockedSchedule } from '../locked-schedule.js';
import { PRICE_BACKFILL_LOCK_KEY } from '../lock.js';
import { createExchangeHistoryFeed } from './feed.js';
import { describeBackfill, runPriceBackfill } from './job.js';

const GAME: Game = 'poe2';

/** The pause between two files. */
const FILE_GAP_MS = 5_000;

/** A pass with nothing to do is a few cheap queries, so a category that has just started being collected is noticed soon. */
const INTERVAL_MS = 60 * 60_000;

/** After the first price cycle, and after the game-data check, which may have to load the item ids first. */
const FIRST_DELAY_MS = 5 * 60_000;

interface Logger {
    info(message: string): void;
    warn(message: string): void;
    error(details: { err: unknown }, message: string): void;
}

/**
 * Starts the hourly price backfill and returns the function that stops it (aborting a pass in flight). It has its own
 * fetcher, lock and timer: neither a long pass nor a wait the source asked for can hold up the price cycle.
 */
export function startPriceBackfill({ db, log }: { db: Kysely<Database>; log: Logger }): () => Promise<void> {
    const abort = new AbortController();
    const sleep = (ms: number) => delay(ms, undefined, { signal: abort.signal, ref: false });
    const fetcher = createFetcher({ userAgent: toUserAgent(env.COLLECTOR_CONTACT), gapMs: FILE_GAP_MS, sleep });
    const feed = createExchangeHistoryFeed({ game: GAME, fetcher, sleep });
    // Its own pool, for the lock connection held through a pass.
    const pool = new Pool({ connectionString: env.DATABASE_URL, max: 1 });

    pool.on('error', () => undefined);

    const schedule = startLockedSchedule({
        pool,
        lockKey: PRICE_BACKFILL_LOCK_KEY,
        run: () => runPriceBackfill({ db, game: GAME, feed, signal: abort.signal, onProblem: (message) => log.warn(message) }),
        onResult: (result) => describeBackfill(result).forEach((line) => log.info(line)),
        onError: (error) => {
            // Stopping mid-request is how a shutdown ends a pass; the next process carries on from there.
            if (!abort.signal.aborted) log.error({ err: error }, 'Price backfill failed');
        },
        toNextDelayMs: () => INTERVAL_MS,
        firstDelayMs: FIRST_DELAY_MS,
    });

    return async () => {
        abort.abort();
        await schedule.stop();
        await pool.end();
    };
}
