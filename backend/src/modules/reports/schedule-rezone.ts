import { zonedParts, zonedTime } from '../../common/utils/workspace-time-zone.util';

/** Reports go out at 06:00 on the owner's clock, not on the server's. */
export const SEND_HOUR = 6;

/**
 * Where a stored next run lands after its owner moves from one zone to another (#1394): 06:00
 * in the new zone on the same calendar day the run fell on in the old one, so it still covers
 * the same day, week or month. Null when that instant is not ahead of `now`: the stored run is
 * due or nearly so, and the hourly send takes it as it is.
 */
export function rezonedRun(stored: Date, from: string, to: string, now: Date): Date | null {
  const day = zonedParts(stored, from);
  const moved = zonedTime(day.year, day.month, day.day, SEND_HOUR, to);
  return moved > now ? moved : null;
}
