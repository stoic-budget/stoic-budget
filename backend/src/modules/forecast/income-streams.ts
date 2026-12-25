import type { IncomeRow } from './forecast.engine';

/**
 * Income rows by payer, a payer paying in two currencies as two streams: their
 * amounts do not compare. Rows with no payer name are left out.
 */
export function incomeStreams(rows: IncomeRow[]): Map<string, IncomeRow[]> {
  const streams = new Map<string, IncomeRow[]>();
  for (const row of rows) {
    const payer = (row.counterpartyName ?? '').trim().toLowerCase();
    const key = `${payer}|${(row.currency ?? '').toUpperCase()}`;
    if (payer) streams.set(key, [...(streams.get(key) ?? []), row]);
  }
  return streams;
}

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
 * stays there).
 */
export function monthlyPayDay(paydays: ReadonlyArray<{ date: string }>): number {
  const dates = paydays.map(payday => payday.date);
  const movedForWeekends = !dates.some(date => weekday(date) === 0 || weekday(date) === 6);
  let [from, to] = [1, 31];
  for (const date of [...dates].reverse()) {
    const [low, high] = daysItStandsFor(date, movedForWeekends);
    if (low > to || high < from) break;
    [from, to] = [Math.max(from, low), Math.min(to, high)];
  }
  return from;
}

/** The days of the month a payday may stand for, the last day of a month meaning any day after it too. */
function daysItStandsFor(date: string, movedForWeekends: boolean): [number, number] {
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
