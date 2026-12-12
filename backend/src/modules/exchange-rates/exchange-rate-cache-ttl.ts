const TODAY_MS = 4 * 3600 * 1000;
/** A past day's rate is settled, but the cache outlives restarts: a corrected row must get in. */
const PAST_MS = 30 * 24 * 3600 * 1000;

export const rateTtlMs = (isToday: boolean): number => (isToday ? TODAY_MS : PAST_MS);
