import type { Pool } from 'pg';
import { GAME_DATA_LOCK_KEY } from '../lock.js';
import { startLockedSchedule, type LockedSchedule } from '../locked-schedule.js';
import type { GameDataJobResult } from './job.js';

/** A day: patches land a few times a month, and a check that finds nothing new costs three small requests. */
export const GAME_DATA_INTERVAL_MS = 24 * 60 * 60_000;

/** The first retry after a load that did not work: the price backfill may be waiting for the item ids it brings. */
export const GAME_DATA_RETRY_MS = 60 * 60_000;

/** After boot, so the API is up first. A restart re-checks soon; when nothing changed that check downloads nothing big. */
export const GAME_DATA_FIRST_DELAY_MS = 60_000;

export interface GameDataScheduleOptions {
    pool: Pool;
    run: () => Promise<GameDataJobResult>;
    onResult: (result: GameDataJobResult) => void;
    onError: (message: string, error: unknown) => void;
    intervalMs?: number;
    retryMs?: number;
    firstDelayMs?: number;
}

/**
 * The pause before the next check. A check that worked is followed by a day; one that did not is tried again after an
 * hour, then two, four and so on up to a day. Some failures repeat until something else changes (table layouts that lag a
 * patch), and each try can download 230 MB from a CDN that blocks heavy use.
 */
export function toCheckDelayMs(failuresInARow: number, intervalMs = GAME_DATA_INTERVAL_MS, retryMs = GAME_DATA_RETRY_MS): number {
    if (!failuresInARow) return intervalMs;

    return Math.min(retryMs * 2 ** (failuresInARow - 1), intervalMs);
}

function hasWorked(result: GameDataJobResult | null): boolean {
    return result?.status === 'loaded' || result?.status === 'unchanged';
}

/** Runs the game-data check on a timer, under its own advisory lock, so only one process loads at a time. */
export function startGameDataSchedule(options: GameDataScheduleOptions): LockedSchedule {
    let failuresInARow = 0;

    return startLockedSchedule({
        pool: options.pool,
        lockKey: GAME_DATA_LOCK_KEY,
        run: options.run,
        onResult: options.onResult,
        onError: (error) => options.onError('Game data check failed', error),
        toNextDelayMs: (result) => {
            failuresInARow = hasWorked(result) ? 0 : failuresInARow + 1;

            return toCheckDelayMs(failuresInARow, options.intervalMs, options.retryMs);
        },
        firstDelayMs: options.firstDelayMs ?? GAME_DATA_FIRST_DELAY_MS,
    });
}
