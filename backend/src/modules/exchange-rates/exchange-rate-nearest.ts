import { LessThanOrEqual, MoreThan } from 'typeorm';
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
 * The stored rate closest to `rateDate` on one side of it, direct or reverse
 * pair, marked stale: `before` is the latest on or before the day, `after`
 * the earliest after it. `scope` narrows the table (a workspace's own rates).
 */
export async function nearestStoredQuote(
  table: RateTable,
  scope: Record<string, string>,
  pair: { from: string; to: string },
  rateDate: string,
  side: 'before' | 'after',
): Promise<RateQuote | null> {
  const day = new Date(rateDate);
  const when = side === 'before' ? LessThanOrEqual(day) : MoreThan(day);
  const order = { rateDate: side === 'before' ? 'DESC' : 'ASC' };
  const [direct, reverse] = [
    await table.findOne({
      where: { ...scope, baseCurrency: pair.from, targetCurrency: pair.to, rateDate: when },
      order,
    }),
    await table.findOne({
      where: { ...scope, baseCurrency: pair.to, targetCurrency: pair.from, rateDate: when },
      order,
    }),
  ];
  const candidates = [asQuote(direct, false), asQuote(reverse, true)].filter(
    (quote): quote is RateQuote => quote !== null,
  );
  return closestQuote(candidates, side);
}

/**
 * The earliest rate after `rateDate`, from the provider's table and, with a
 * workspace, its hand-entered one (only for `allowLater` lookups).
 */
export async function laterStoredQuote(
  [provider, manual]: [RateTable, RateTable | null | undefined | ''],
  workspaceId: string | null,
  pair: { from: string; to: string },
  rateDate: string,
): Promise<RateQuote | null> {
  return closestQuote(
    [
      await nearestStoredQuote(provider, {}, pair, rateDate, 'after'),
      manual && workspaceId
        ? await nearestStoredQuote(manual, { workspaceId }, pair, rateDate, 'after')
        : null,
    ],
    'after',
  );
}

/** The quote nearest the day among those found on one side of it. */
export function closestQuote(
  quotes: Array<RateQuote | null>,
  side: 'before' | 'after',
): RateQuote | null {
  const found = quotes.filter((quote): quote is RateQuote => quote !== null);
  found.sort((a, b) =>
    side === 'before' ? b.rateDate.localeCompare(a.rateDate) : a.rateDate.localeCompare(b.rateDate),
  );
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
