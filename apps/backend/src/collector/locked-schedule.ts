import type { Pool } from 'pg';
import { withCollectorLock } from './lock.js';

export interface LockedScheduleOptions<T> {
    /** Pool the lock connection comes from. */
    pool: Pool;
    /** The job's own advisory lock, so that only one process runs it at a time and no other job waits for it. */
    lockKey: number;
    run: () => Promise<T>;
    onResult: (result: T) => void;
    onError: (error: unknown) => void;
    /** The pause between the end of one run and the start of the next, given its result (null when it threw or was skipped). */
    toNextDelayMs: (result: T | null) => number;
    /** The pause before the first run, so the API is up first. */
    firstDelayMs: number;
}

export interface LockedSchedule {
    /** Stops scheduling and waits for a run in flight. */
    stop(): Promise<void>;
}

/** Runs a background job on a timer under its own advisory lock. A run that finds the lock taken is skipped. */
export function startLockedSchedule<T>(options: LockedScheduleOptions<T>): LockedSchedule {
    let timer: NodeJS.Timeout | undefined;
    let inFlight: Promise<unknown> = Promise.resolve();
    let stopped = false;

    function schedule(delayMs: number): void {
        if (stopped) return;

        timer = setTimeout(() => {
            inFlight = withCollectorLock(options.pool, options.run, options.lockKey)
                .then((locked) => {
                    if (!locked.ran) return null;

                    options.onResult(locked.value);

                    return locked.value;
                })
                .catch((error: unknown) => {
                    options.onError(error);

                    return null;
                })
                .then((result) => schedule(options.toNextDelayMs(result)));
        }, delayMs);
        // A pending timer alone must not keep the process alive.
        timer.unref();
    }

    schedule(options.firstDelayMs);

    return {
        async stop() {
            stopped = true;
            clearTimeout(timer);
            await inFlight;
        },
    };
}
