import { formatDay } from '../../../contracts/money/day';

/** How many months the page lists when the period shown is among them. */
const MONTHS_LISTED = 12;

/** The `YYYY-MM` month `delta` months from `month`. */
function shiftMonth(month: string, delta: number): string {
  const [year, index] = month.split('-').map(Number);
  return formatDay(new Date(Date.UTC(year, index - 1 + delta, 1))).slice(0, 7);
}

/**
 * The months beside the transactions, newest first: the twelve up to this month,
 * whatever period is open, so picking one moves the highlight and never the cards.
 * A period outside them stretches the list just far enough to show it.
 * `before` is the first day after the newest month, for a half-open date range.
 */
export function overviewMonths(
  thisMonth: string,
  period: { dateFrom?: Date; dateTo?: Date },
): { months: string[]; first: string; before: string } {
  const to = period.dateTo ? formatDay(period.dateTo).slice(0, 7) : thisMonth;
  const from = period.dateFrom ? formatDay(period.dateFrom).slice(0, 7) : thisMonth;
  const newest = to > thisMonth ? to : thisMonth;
  const window = shiftMonth(thisMonth, 1 - MONTHS_LISTED);
  const oldest = from < window ? from : window;
  const months: string[] = [];
  for (let month = newest; month >= oldest; month = shiftMonth(month, -1)) {
    months.push(month);
  }
  return { months, first: `${oldest}-01`, before: `${shiftMonth(newest, 1)}-01` };
}
