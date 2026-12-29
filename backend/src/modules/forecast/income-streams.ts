import type { IncomeRow } from './forecast.engine';

/**
 * Income rows by payer, a payer paying in two currencies as two streams: their
 * amounts do not compare. Rows with no payer name are left out.
 */
export function incomeStreams(rows: IncomeRow[]): Map<string, IncomeRow[]> {
  const streams = new Map<string, IncomeRow[]>();
  for (const row of rows) {
    const key = streamKey(row);
    if (row.counterpartyName?.trim()) streams.set(key, [...(streams.get(key) ?? []), row]);
  }
  return streams;
}

/** The stream a row, or a payer detected from one (its label as the name), belongs to. */
export const streamKey = (row: Pick<IncomeRow, 'counterpartyName' | 'currency'>): string =>
  `${(row.counterpartyName ?? '').trim().toLowerCase()}|${(row.currency ?? '').toUpperCase()}`;

/**
 * The day of the month a monthly payer pays on, from its paydays (dated YYYY-MM-DD,
 * oldest first). A payday on the last day of a month shorter than 31 days may
 * have been cut short (a payer of the 31st pays on 30 April): it only says the
 * day is at least that one. A payday on a Friday may have been moved early for
 * the weekend after it (a payer of the 30th pays on Friday 27 February when the
 * 28th is a Saturday), unless the payer has been paid on a weekend before: then
 * its bank books on weekends. Read from the latest payday back, the day is the
 * earliest one every payday agrees with; an older payday that does not agree is
 * from before the payer changed its day (a payer who moved to the month's end
 * stays there). Only a Monday that alone raised the day is let off: an older
 * payday that agrees with the days without it shows it was paid late (a payer
 * of the 30th paid on Monday 31 August for the Sunday 30th).
 */
export function monthlyPayDay(paydays: ReadonlyArray<{ date: string }>): number {
  const dates = paydays.map(payday => payday.date);
  const movedForWeekends = !dates.some(date => weekday(date) === 0 || weekday(date) === 6);
  let agreed: Days = [1, 31];
  // The days agreed without the latest Monday that raised them: it may have been paid late.
  let withoutMonday: Days | null = null;
  for (const [index, date] of [...dates].reverse().entries()) {
    const days = daysItStandsFor(date, movedForWeekends);
    const both = overlap(agreed, days);
    if (both) {
      const raised = index > 0 && movedForWeekends && weekday(date) === 1 && both[0] > agreed[0];
      withoutMonday = raised ? agreed : withoutMonday && overlap(withoutMonday, days);
      agreed = both;
      continue;
    }
    // An older payday that disagrees: the Monday was paid late if the days without it agree.
    const instead = withoutMonday && overlap(withoutMonday, days);
    if (!instead) break;
    [agreed, withoutMonday] = [instead, null];
  }
  return agreed[0];
}

type Days = [number, number];

const overlap = ([a, b]: Days, [c, d]: Days): Days | null =>
  Math.max(a, c) <= Math.min(b, d) ? [Math.max(a, c), Math.min(b, d)] : null;

/** The days of the month a payday may stand for, the last day of a month meaning any day after it too. */
function daysItStandsFor(date: string, movedForWeekends: boolean): Days {
  const [year, month, day] = date.split('-').map(Number);
  const monthEnd = new Date(year, month, 0).getDate();
  const latest = movedForWeekends && weekday(date) === 5 ? day + 2 : day;
  return [day, latest >= monthEnd ? 31 : latest];
}

/** 0 for Sunday to 6 for Saturday. */
function weekday(date: string): number {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}
