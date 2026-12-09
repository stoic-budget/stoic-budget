import { todayInZone } from '../../common/utils/workspace-time-zone.util';
import { formatDay, localDay } from '../../contracts/money/day';

/**
 * The day a rate lookup without a date is asked for: today on the workspace's calendar, so a
 * workspace ahead of UTC (Pacific/Kiritimati at 23:30 UTC on the 29th is already the 30th) prices
 * its "today" at its own day. Null when a date was given or there is no workspace: the caller
 * keeps its own day (UTC).
 */
export async function workspaceRateDay(
  date: Date | string | undefined,
  workspaceId: string | undefined,
  zoneOf: (workspaceId: string) => Promise<string>,
): Promise<string | null> {
  return date === undefined && workspaceId ? todayInZone(await zoneOf(workspaceId)) : null;
}

/** The day (YYYY-MM-DD) a date or date string names; an unreadable string names today in UTC. */
export function toDateOnly(date: Date | string): string {
  if (typeof date === 'string') {
    const dateOnly = /^\d{4}-\d{2}-\d{2}/.exec(date);
    if (dateOnly) {
      return dateOnly[0];
    }
    const parsed = new Date(date);
    // With no zone it was read on the server's clock, so its day is read back on it too.
    return Number.isNaN(parsed.getTime()) ? formatDay(new Date()) : localDay(parsed);
  }
  return formatDay(date);
}
