import { type PayPeriodContext, periodBounds, periodOf } from '../../../contracts';
import { formatDay } from '../../../contracts/money/day';
import { orCalendar } from '../../pay-period/pay-period-dates';

/** How many months the page lists up to this one. */
const MONTHS_LISTED = 12;

/** Days to count rows in, both ends included. */
type Days = { first: string; last: string };

/** A card beside the transactions: the month it is named after and the days it holds. */
export type MonthCard = { month: string } & Days;

/** `YYYY-MM` from a month counted from year 0, whole numbers only: no two-digit-year guess. */
function monthKey(index: number): string {
  const year = Math.floor(index / 12);
  return `${String(year).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`;
}

function monthIndex(key: string): number {
  const [year, month] = key.split('-').map(Number);
  return year * 12 + month - 1;
}

/** The period helpers count on four-digit years for a month and its neighbours. */
const inReach = (key: string): boolean => {
  const year = Number(key.slice(0, 4));
  return year >= 1001 && year <= 9998;
};

/** First and last day of a calendar `YYYY-MM` month. */
function monthDays(key: string): Days {
  const [year, month] = key.split('-').map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  return { first: `${key}-01`, last: `${key}-${String(days).padStart(2, '0')}` };
}

/** The days of the workspace month named `key`, the ones a click on its card opens. */
function cardDays(context: PayPeriodContext | null | undefined, key: string): Days {
  if (!inReach(key)) return monthDays(key);
  const { from, to } = periodBounds(orCalendar(context), key);
  return { first: from, last: to };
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
  if (!inReach(day)) return day.slice(0, 7);
  return periodOf(orCalendar(context), day);
}

/**
 * The months beside the transactions, newest first: the twelve up to the workspace
 * month `today` falls in, the same whichever of them is open, so picking one moves the
 * highlight and never the cards. An open month (`openMonth`) outside them gets one card
 * of its own, above or below. Each card holds its workspace month's days; `ranges` are
 * the days to count rows in.
 */
export function overviewMonths(
  context: PayPeriodContext | null | undefined,
  today: string,
  open: string | null,
): { months: MonthCard[]; ranges: Days[] } {
  const thisMonth = periodOf(orCalendar(context), today);
  const newest = monthIndex(thisMonth);
  const twelve = Array.from({ length: MONTHS_LISTED }, (_, back) => monthKey(newest - back));
  // The twelve periods follow one another: one range from the oldest's first day.
  const ranges = [
    {
      first: cardDays(context, twelve[twelve.length - 1]).first,
      last: cardDays(context, thisMonth).last,
    },
  ];
  const card = (month: string): MonthCard => ({ month, ...cardDays(context, month) });
  if (open === null || twelve.includes(open)) {
    return { months: twelve.map(card), ranges };
  }
  const keys = open > thisMonth ? [open, ...twelve] : [...twelve, open];
  return { months: keys.map(card), ranges: [...ranges, cardDays(context, open)] };
}

/** Each card's rows: the per-day counts that fall within its days. */
export function countByMonth(
  months: MonthCard[],
  days: Array<{ day: string; count: number }>,
): Array<{ month: string; count: number }> {
  return months.map(({ month, first, last }) => ({
    month,
    count: days.reduce(
      (sum, row) => (row.day >= first && row.day <= last ? sum + row.count : sum),
      0,
    ),
  }));
}
