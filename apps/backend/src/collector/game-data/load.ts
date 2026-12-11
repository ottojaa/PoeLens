import { Pool } from 'pg';
import { env } from '../../config/env.js';
import { db } from '../../db/kysely.js';
import { toUserAgent } from '../index.js';
import { GAME_DATA_LOCK_KEY, withCollectorLock } from '../lock.js';
import { describeResult, runGameDataJob } from './job.js';
import { createCdnGameDataSource } from './source.js';

/**
 * Runs one game-data check now, under the same lock as the daily one, and prints the result. `--force` loads even when
 * the current snapshot is already at this patch. It ignores GAME_DATA_ENABLED, which only controls the daily check.
 * Dev: `nx run @poelens/backend:game-data` (`-- --force`). Production: `node dist/apps/backend/src/collector/game-data/load.js`.
 */
async function main(): Promise<void> {
    const source = createCdnGameDataSource({ userAgent: toUserAgent(env.COLLECTOR_CONTACT) });
    const pool = new Pool({ connectionString: env.DATABASE_URL, max: 1 });

    // An idle-client error would otherwise crash the process.
    pool.on('error', () => undefined);

    try {
        const locked = await withCollectorLock(pool, () => runGameDataJob({ db, source, force: process.argv.includes('--force') }), GAME_DATA_LOCK_KEY);

        if (!locked.ran) {
            console.error('Another game-data load is running; nothing done');
            process.exitCode = 1;

            return;
        }

        console.log(describeResult(locked.value));
        process.exitCode = locked.value.status === 'unchanged' || locked.value.status === 'loaded' ? 0 : 1;
    } finally {
        await pool.end();
        await db.destroy();
    }
}

main().catch((error: unknown) => {
    console.error('Game data load failed:', error);
    process.exit(1);
});
