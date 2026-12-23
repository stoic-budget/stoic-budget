import { type PayPeriodContext, periodOf } from '../../../contracts';
import { formatDay } from '../../../contracts/money/day';
import { orCalendar } from '../../pay-period/pay-period-dates';

/** How many months the page lists up to this one. */
const MONTHS_LISTED = 12;

/** `YYYY-MM` from a month counted from year 0, whole numbers only: no two-digit-year guess. */
function monthKey(index: number): string {
  const year = Math.floor(index / 12);
  return `${String(year).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`;
}

function monthIndex(key: string): number {
  const [year, month] = key.split('-').map(Number);
  return year * 12 + month - 1;
}

/** First and last day of a `YYYY-MM` month. */
function monthDays(key: string): { first: string; last: string } {
  const [year, month] = key.split('-').map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  return { first: `${key}-01`, last: `${key}-${String(days).padStart(2, '0')}` };
}

/**
 * The month an open period is named after, the way the workspace names its months:
 * a month that starts on the 16th or later is the next one (16 December – 15 January
 * is January). Null when no period is open.
 */
export function openMonth(
  context: PayPeriodContext | null | undefined,
  period: { dateFrom?: Date; dateTo?: Date },
): string | null {
  const date = period.dateFrom ?? period.dateTo;
  if (!date) return null;
  const day = formatDay(date);
  const year = Number(day.slice(0, 4));
  // The period helpers count on four-digit years for a month and its neighbours.
  if (year < 1001 || year > 9998) return day.slice(0, 7);
  return periodOf(orCalendar(context), day);
}

/**
 * The months beside the transactions, newest first: the twelve up to this month, the
 * same whichever of them is open, so picking one moves the highlight and never the
 * cards. An open month (`openMonth`) outside them gets one card of its own, above or below.
 * `ranges` are the days to count rows in, both ends included.
 */
export function overviewMonths(
  thisMonth: string,
  open: string | null,
): { months: string[]; ranges: Array<{ first: string; last: string }> } {
  const newest = monthIndex(thisMonth);
  const months = Array.from({ length: MONTHS_LISTED }, (_, back) => monthKey(newest - back));
  const ranges = [
    { first: monthDays(months[months.length - 1]).first, last: monthDays(thisMonth).last },
  ];
  if (open === null || months.includes(open)) {
    return { months, ranges };
  }
  return {
    months: open > thisMonth ? [open, ...months] : [...months, open],
    ranges: [...ranges, monthDays(open)],
  };
}
