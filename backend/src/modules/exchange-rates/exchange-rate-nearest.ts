import { LessThanOrEqual } from 'typeorm';
import type { RateQuote } from './exchange-rates.service';

/** A stored rate row, provider's or hand-entered. */
interface RateRow {
  rate: number | string;
  rateDate: Date | string;
}

/** The one query both rate tables answer here. */
interface RateTable {
  findOne(options: { where: object; order: object }): Promise<RateRow | null>;
}

/**
 * The latest stored rate on or before `rateDate`, direct or reverse pair,
 * marked stale. `scope` narrows the table (a workspace's own rates). A rate
 * from after the day is never used: converting a March payment at a
 * September rate would be silently wrong.
 */
export async function nearestStoredQuote(
  table: RateTable,
  scope: Record<string, string>,
  pair: { from: string; to: string },
  rateDate: string,
): Promise<RateQuote | null> {
  const when = LessThanOrEqual(new Date(rateDate));
  const order = { rateDate: 'DESC' };
  const direct = await table.findOne({
    where: { ...scope, baseCurrency: pair.from, targetCurrency: pair.to, rateDate: when },
    order,
  });
  const reverse = await table.findOne({
    where: { ...scope, baseCurrency: pair.to, targetCurrency: pair.from, rateDate: when },
    order,
  });
  return closestQuote([asQuote(direct, false), asQuote(reverse, true)]);
}

/** The latest of the quotes found on or before the day; of two on one day, the one given first. */
export function closestQuote(quotes: Array<RateQuote | null>): RateQuote | null {
  const found = quotes.filter((quote): quote is RateQuote => quote !== null);
  found.sort((a, b) => b.rateDate.localeCompare(a.rateDate));
  return found[0] ?? null;
}

function asQuote(row: RateRow | null, invert: boolean): RateQuote | null {
  const rate = Number(row?.rate);
  if (!(row && Number.isFinite(rate) && rate > 0)) return null;
  const rateDate =
    row.rateDate instanceof Date
      ? row.rateDate.toISOString().slice(0, 10)
      : String(row.rateDate).slice(0, 10);
  return { rate: invert ? 1 / rate : rate, rateDate, stale: true };
}
