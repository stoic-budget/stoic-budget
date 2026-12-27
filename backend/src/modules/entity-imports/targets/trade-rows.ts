import type { InvestmentHolding } from '../../../entities/investment-holding.entity';
import type { TradeEvent, TradeKind } from '../../investments/trade-ledger';
import {
  currencyProblemRow,
  type DateOrder,
  normalizeCurrencyCode,
  parseImportDate,
  parseImportNumber,
} from '../helpers/import-values';
import { resolveWording } from '../money-wording';
import type { ImportContext, RowResult } from './target.types';

/**
 * Holdings a sheet's ticker names. Stored symbols carry a market (VWCE.DE,
 * ACME.US); a broker often writes the bare ticker, which then matches the
 * one holding with that ticker on any market.
 */
export function bySymbol(holdings: InvestmentHolding[], raw: string, normalized: string) {
  const exact = holdings.filter(holding => holding.symbol === normalized);
  if (exact.length > 0 || raw.includes('.')) return exact;
  const ticker = raw.toUpperCase();
  return holdings.filter(holding => holding.symbol?.split('.')[0] === ticker);
}

/** The currency a holding's trades are in: its stored trades', else its price's, else the import's. */
export function heldCurrency(
  book: { currency: string | null; holding: Pick<InvestmentHolding, 'priceCurrency'> },
  fallback: string,
): string {
  return book.currency ?? book.holding.priceCurrency ?? fallback;
}

/**
 * What a trade row is and on which day; or why it is refused before a holding is opened for it:
 * no kind, no date, or a price or amount naming no currency the app knows, or two.
 */
export function startOfRow(
  index: number,
  row: string[],
  ctx: ImportContext,
  order: DateOrder | null,
): { stated: TradeKind | 'balance'; date: string } | RowResult {
  const stated = resolveWording('tradeKind', ctx.cell(row, 'kind')) as TradeKind | 'balance' | null;
  if (!stated) {
    return { index, status: 'error', reason: 'kind' };
  }
  const date = parseImportDate(ctx.cell(row, 'date'), order);
  if (!date) {
    return { index, status: 'error', reason: 'date' };
  }
  const problem = ['price', 'amount']
    .map(field => parseImportNumber(ctx.cell(row, field), null, ctx.cell(row, 'currency')).problem)
    .find(Boolean);
  return problem ? currencyProblemRow(index, problem) : { stated, date };
}

/**
 * The currency of a trade row: its currency column, else what its price or amount names, else
 * the holding's. Or why the row cannot join the holding: another currency than the trades it
 * already has.
 */
export function tradeCurrency(
  index: number,
  row: string[],
  ctx: ImportContext,
  money: ReadonlyArray<{ currency: string | null }>,
  book: { currency: string | null; holding: Pick<InvestmentHolding, 'priceCurrency'> },
): string | RowResult {
  const currency =
    normalizeCurrencyCode(ctx.cell(row, 'currency')) ??
    money.find(cell => cell.currency)?.currency ??
    heldCurrency(book, ctx.currency);
  return book.currency && book.currency !== currency
    ? { index, status: 'error', reason: 'currency' }
    : currency;
}

/** "3:1", "3 for 1", "3-for-1", "1/10", "1 to 10": new units for old. */
export function parseRatio(raw: string): { to: number; from: number } | null {
  const match =
    /^\s*(\d+(?:[.,]\d+)?)\s*(?::|\/|-?\s*for\s*-?|to|за|к)\s*(\d+(?:[.,]\d+)?)\s*$/i.exec(raw);
  if (!match) return null;
  const to = Number(match[1].replace(',', '.'));
  const from = Number(match[2].replace(',', '.'));
  return to > 0 && from > 0 ? { to, from } : null;
}

/** Two trades of one holding that say the same thing: kind, day and every figure. */
export function sameTrade(stored: TradeEvent, row: Omit<TradeEvent, 'id'>): boolean {
  const same = (a: number | null, b: number | null) =>
    a === null || b === null ? a === b : Math.abs(a - b) < 1e-9;
  return (
    stored.kind === row.kind &&
    stored.date === row.date &&
    same(stored.quantity, row.quantity) &&
    same(stored.price, row.price) &&
    same(stored.fee, row.fee) &&
    same(stored.amount, row.amount) &&
    same(stored.splitFrom, row.splitFrom) &&
    same(stored.splitTo, row.splitTo)
  );
}
