import type { Kysely } from 'kysely';
import { Pool } from 'pg';
import { env } from '../../config/env.js';
import type { Database } from '../../db/schema.js';
import { toUserAgent } from '../index.js';
import { describeResult, runGameDataJob } from './job.js';
import { startGameDataSchedule } from './schedule.js';
import { createCdnGameDataSource } from './source.js';

interface Logger {
    info(message: string): void;
    warn(message: string): void;
    error(details: { err: unknown }, message: string): void;
}

/** Starts the daily game-data check and returns the function that stops it (aborting a load in flight). */
export function startGameData({ db, log }: { db: Kysely<Database>; log: Logger }): () => Promise<void> {
    const source = createCdnGameDataSource({ userAgent: toUserAgent(env.COLLECTOR_CONTACT) });
    const abort = new AbortController();
    // Its own pool, for the lock connection held through a load.
    const pool = new Pool({ connectionString: env.DATABASE_URL, max: 1 });

    pool.on('error', () => undefined);

    const schedule = startGameDataSchedule({
        pool,
        run: () => runGameDataJob({ db, source, signal: abort.signal }),
        onResult: (result) =>
            result.status === 'unchanged' || result.status === 'loaded' ? log.info(describeResult(result)) : log.warn(describeResult(result)),
        onError: (message, error) => log.error({ err: error }, message),
    });

    return async () => {
        abort.abort();
        await schedule.stop();
        await pool.end();
    };
}
