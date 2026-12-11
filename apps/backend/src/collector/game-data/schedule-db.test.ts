import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createTestDatabase, SKIP_DB_TESTS, type TestDatabase } from '../../testing/test-database.js';
import { COLLECTOR_LOCK_KEY, GAME_DATA_LOCK_KEY, withCollectorLock } from '../lock.js';
import type { GameDataJobResult } from './job.js';
import { startGameDataSchedule } from './schedule.js';

const UNCHANGED: GameDataJobResult = { status: 'unchanged', patchVersion: '9.0.0.1' };

describe.skipIf(SKIP_DB_TESTS)('the game-data schedule', () => {
    let test: TestDatabase;
    let pool: Pool;

    beforeAll(async () => {
        test = await createTestDatabase();
        pool = new Pool({ connectionString: test.url, max: 3 });
    });

    afterAll(async () => {
        await pool.end();
        await test.close();
    });

    /** Starts a schedule whose first check is due now, gives it up to a second to run, and stops it (which waits for it). */
    async function firstCheck() {
        const run = vi.fn(async () => UNCHANGED);
        const onResult = vi.fn();
        const schedule = startGameDataSchedule({ pool, run, onResult, onError: () => undefined, firstDelayMs: 0, intervalMs: 60 * 60_000 });

        for (let attempt = 0; attempt < 100 && !run.mock.calls.length; attempt += 1) await new Promise((resolve) => setTimeout(resolve, 10));

        await schedule.stop();

        return { run, onResult };
    }

    it('runs the check under its own lock and reports the result, even while a price cycle holds the collector lock', async () => {
        const result = await withCollectorLock(pool, firstCheck, COLLECTOR_LOCK_KEY);

        expect(result.ran).toBe(true);

        const { run, onResult } = (result as { ran: true; value: Awaited<ReturnType<typeof firstCheck>> }).value;

        expect(run).toHaveBeenCalledTimes(1);
        expect(onResult).toHaveBeenCalledWith(UNCHANGED);
    });

    it('skips the check while another process holds the game-data lock', async () => {
        const result = await withCollectorLock(pool, firstCheck, GAME_DATA_LOCK_KEY);
        const { run, onResult } = (result as { ran: true; value: Awaited<ReturnType<typeof firstCheck>> }).value;

        expect(run).not.toHaveBeenCalled();
        expect(onResult).not.toHaveBeenCalled();
    });
});
