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
 * The day of the month a monthly payer pays on, from its paydays (YYYY-MM-DD,
 * oldest first). A payday on the last day of a month shorter than 31 days may
 * have been cut short (a payer of the 31st pays on 30 April), so the latest
 * payday that was not says the day; with none, the last payday's day.
 */
export function monthlyPayDay(dates: readonly string[]): number {
  const day = (date: string) => Number(date.slice(8, 10));
  const cutShort = (date: string) => {
    const [year, month] = date.split('-').map(Number);
    const monthEnd = new Date(year, month, 0).getDate();
    return monthEnd < 31 && day(date) === monthEnd;
  };
  const free = [...dates].reverse().find(date => !cutShort(date));
  return day(free ?? dates[dates.length - 1]);
}
