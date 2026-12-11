import type { Pool } from 'pg';
import { GAME_DATA_LOCK_KEY, withCollectorLock } from '../lock.js';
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

export interface GameDataSchedule {
    /** Stops scheduling and waits for a check in flight. */
    stop(): Promise<void>;
}

/** Runs the game-data check on a timer, under its own advisory lock, so only one process loads at a time. */
export function startGameDataSchedule(options: GameDataScheduleOptions): GameDataSchedule {
    const intervalMs = options.intervalMs ?? GAME_DATA_INTERVAL_MS;
    let timer: NodeJS.Timeout | undefined;
    let inFlight: Promise<unknown> = Promise.resolve();
    let stopped = false;

    function schedule(delayMs: number): void {
        if (stopped) return;

        timer = setTimeout(() => {
            inFlight = withCollectorLock(options.pool, options.run, GAME_DATA_LOCK_KEY)
                .then((locked) => {
                    if (locked.ran) options.onResult(locked.value);
                })
                .catch((error: unknown) => options.onError('Game data check failed', error))
                .finally(() => schedule(intervalMs));
        }, delayMs);
        // A pending timer alone must not keep the process alive.
        timer.unref();
    }

    schedule(options.firstDelayMs ?? GAME_DATA_FIRST_DELAY_MS);

    return {
        async stop() {
            stopped = true;
            clearTimeout(timer);
            await inFlight;
        },
    };
}
