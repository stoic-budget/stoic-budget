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
 * day is at least that one, so the latest payday that was not cut short wins
 * when its day is later (a payer who moved to the month's end stays there).
 */
export function monthlyPayDay(paydays: ReadonlyArray<{ date: string }>): number {
  const dates = paydays.map(payday => payday.date);
  const day = (date: string) => Number(date.slice(8, 10));
  const cutShort = (date: string) => {
    const [year, month] = date.split('-').map(Number);
    const monthEnd = new Date(year, month, 0).getDate();
    return monthEnd < 31 && day(date) === monthEnd;
  };
  const last = dates[dates.length - 1];
  if (!cutShort(last)) return day(last);
  const free = [...dates].reverse().find(date => !cutShort(date));
  return Math.max(day(last), free ? day(free) : 0);
}
