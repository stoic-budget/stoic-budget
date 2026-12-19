/** How long into the next month a recap may still go out: after that it is old news. */
const SEND_WINDOW_DAYS = 7;
/** Local hour from which it is sent, so it is not the first thing at midnight. */
const SEND_FROM_HOUR = 9;

interface LocalClock {
  year: number;
  month: number;
  day: number;
  hour: number;
}

function localClock(timeZone: string | null, now: Date): LocalClock {
  const parts = (zone: string) =>
    Object.fromEntries(
      new Intl.DateTimeFormat('en-CA', {
        timeZone: zone,
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        hourCycle: 'h23',
      })
        .formatToParts(now)
        .map(part => [part.type, Number(part.value)]),
    ) as Record<'year' | 'month' | 'day' | 'hour', number>;
  try {
    return parts(timeZone || 'UTC');
  } catch {
    return parts('UTC');
  }
}

/**
 * The month to recap for someone, `YYYY-MM`, or null when it is not the time:
 * the month that ended before their own today, from 9:00 their time on the
 * first day, for the first week. Their own time zone decides when a month ends.
 */
export function recapPeriod(timeZone: string | null, now: Date): string | null {
  const local = localClock(timeZone, now);
  if (local.day > SEND_WINDOW_DAYS || local.hour < SEND_FROM_HOUR) {
    return null;
  }
  const previous = new Date(Date.UTC(local.year, local.month - 2, 1));
  return previous.toISOString().slice(0, 7);
}

/** Whether `period` still has to be sent for a workspace, given what was sent before. */
export function isRecapDue(
  sent: Record<string, string> | null,
  workspaceId: string,
  period: string,
) {
  const last = sent?.[workspaceId];
  return !last || last < period;
}

/** The first and last day of a `YYYY-MM`. */
export function periodDays(period: string): { start: string; end: string } {
  const [year, month] = period.split('-').map(Number);
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { start: `${period}-01`, end: `${period}-${String(last).padStart(2, '0')}` };
}
