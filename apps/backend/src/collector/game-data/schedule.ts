import type { Pool } from 'pg';
import { GAME_DATA_LOCK_KEY } from '../lock.js';
import { startLockedSchedule, type LockedSchedule } from '../locked-schedule.js';
import type { GameDataJobResult } from './job.js';

/** A day: patches land a few times a month, and a check that finds nothing new costs three small requests. */
export const GAME_DATA_INTERVAL_MS = 24 * 60 * 60_000;

/** After boot, so the API is up first. A restart re-checks soon; when nothing changed that check downloads nothing big. */
export const GAME_DATA_FIRST_DELAY_MS = 60_000;

export interface GameDataScheduleOptions {
    pool: Pool;
    run: () => Promise<GameDataJobResult>;
    onResult: (result: GameDataJobResult) => void;
    onError: (message: string, error: unknown) => void;
    intervalMs?: number;
    firstDelayMs?: number;
}

/** Runs the game-data check on a timer, under its own advisory lock, so only one process loads at a time. */
export function startGameDataSchedule(options: GameDataScheduleOptions): LockedSchedule {
    return startLockedSchedule({
        pool: options.pool,
        lockKey: GAME_DATA_LOCK_KEY,
        run: options.run,
        onResult: options.onResult,
        onError: (error) => options.onError('Game data check failed', error),
        intervalMs: options.intervalMs ?? GAME_DATA_INTERVAL_MS,
        firstDelayMs: options.firstDelayMs ?? GAME_DATA_FIRST_DELAY_MS,
    });
}
