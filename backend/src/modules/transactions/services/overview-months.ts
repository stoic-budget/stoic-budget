import { formatDay } from '../../../contracts/money/day';

/** How many months the page lists up to this one. */
const MONTHS_LISTED = 12;

const DAY_MS = 86_400_000;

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
 * The month a period is named after: the one holding its middle day. A month that starts
 * on the 10th runs 10 December – 9 January and is December; one that starts on the 25th
 * runs 25 December – 24 January and is January.
 */
function periodMonth(from?: Date, to?: Date): string | null {
  const ends = [from, to].filter((day): day is Date => day !== undefined);
  if (ends.length === 0) return null;
  const middle = (ends[0].getTime() + ends[ends.length - 1].getTime()) / 2;
  return formatDay(new Date(Math.floor(middle / DAY_MS) * DAY_MS)).slice(0, 7);
}

/**
 * The months beside the transactions, newest first: the twelve up to this month, the
 * same whichever of them is open, so picking one moves the highlight and never the
 * cards. An open month outside them gets one card of its own, above or below.
 * `ranges` are the days to count rows in, both ends included.
 */
export function overviewMonths(
  thisMonth: string,
  period: { dateFrom?: Date; dateTo?: Date },
): { months: string[]; ranges: Array<{ first: string; last: string }> } {
  const newest = monthIndex(thisMonth);
  const months = Array.from({ length: MONTHS_LISTED }, (_, back) => monthKey(newest - back));
  const ranges = [
    { first: monthDays(months[months.length - 1]).first, last: monthDays(thisMonth).last },
  ];
  const open = periodMonth(period.dateFrom, period.dateTo);
  if (open === null || months.includes(open)) {
    return { months, ranges };
  }
  return {
    months: open > thisMonth ? [open, ...months] : [...months, open],
    ranges: [...ranges, monthDays(open)],
  };
}
