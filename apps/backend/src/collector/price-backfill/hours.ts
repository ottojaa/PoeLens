export const HOUR_MS = 3_600_000;

export const toHourStart = (time: Date): Date => new Date(Math.floor(time.getTime() / HOUR_MS) * HOUR_MS);

/** Where the prices of an hour of trades go: its end, since a live snapshot also shows the hour before it. */
export const toPriceTime = (hour: Date): Date => new Date(hour.getTime() + HOUR_MS);

/** True when a price at the end of `hour` falls in an earlier hour than `collected`, so that no hour gets both. */
export function isBeforeCollected(hour: Date, collected: Date): boolean {
    return toPriceTime(hour) < toHourStart(collected);
}

/**
 * The hours of trades to fill between a league's first seen time and a category's first collected price: from the hour
 * the league appeared in, up to the last one `isBeforeCollected`. `to` is exclusive; an empty range has `from >= to`.
 */
export function toMissedHours(firstSeen: Date, firstCollected: Date): { from: Date; to: Date } {
    return { from: toHourStart(firstSeen), to: new Date(toHourStart(firstCollected).getTime() - HOUR_MS) };
}
