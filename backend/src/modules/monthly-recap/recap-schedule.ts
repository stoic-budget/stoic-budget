import {
  addDays,
  type PayPeriodContext,
  periodBounds,
  periodOf,
  shiftMonth,
} from '../../contracts';
import { orCalendar } from '../pay-period/pay-period-dates';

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

/** Whether it is 9:00 or later in their time zone: before that no recap goes out. */
export function isSendHour(timeZone: string | null, now: Date): boolean {
  return localClock(timeZone, now).hour >= SEND_FROM_HOUR;
}

/**
 * The month to recap for someone, `YYYY-MM`, or null when it is not the time:
 * the workspace month (`settings.monthStart`, the calendar month without one)
 * that ended before their own today, from 9:00 their time on the first day of
 * the next, for the first week. Their own time zone decides when a month ends.
 */
export function recapPeriod(
  timeZone: string | null,
  now: Date,
  payPeriod?: PayPeriodContext | null,
): string | null {
  const local = localClock(timeZone, now);
  if (local.hour < SEND_FROM_HOUR) {
    return null;
  }
  const pad = (value: number) => String(value).padStart(2, '0');
  const today = `${local.year}-${pad(local.month)}-${pad(local.day)}`;
  const context = orCalendar(payPeriod);
  const current = periodOf(context, today);
  if (addDays(periodBounds(context, current).from, SEND_WINDOW_DAYS) <= today) {
    return null;
  }
  return shiftMonth(current, -1);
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

/** The first and last day of the workspace month named `period` (`YYYY-MM`). */
export function periodDays(
  period: string,
  payPeriod?: PayPeriodContext | null,
): { start: string; end: string } {
  const { from, to } = periodBounds(orCalendar(payPeriod), period);
  return { start: from, end: to };
}
