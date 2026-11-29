import type { ParsedTransaction } from '../interfaces/parsed-statement.interface';
import { amountSide } from './tabular-amount.helper';

type ColumnMapping = Record<string, number>;

/**
 * A plain export ("Date, Description, Amount") has no payee column: its
 * description is who was paid. Without this every row would read "Unknown".
 * A purpose column (Назначение, Purpose) stays a purpose.
 */
export function descriptionAsPayee(headers: string[], mapping: ColumnMapping): ColumnMapping {
  const index = mapping.purpose;
  if (mapping.counterparty !== undefined || index === undefined) return mapping;
  if (!/description|описание/i.test(headers[index] ?? '')) return mapping;
  const { purpose: _purpose, ...rest } = mapping;
  return { ...rest, counterparty: index };
}

/** The currency most rows carry: a file's own Currency column speaks for the statement. */
export function mostCommonCurrency(
  transactions: Pick<ParsedTransaction, 'currency'>[],
): string | null {
  const counts = new Map<string, number>();
  for (const { currency } of transactions) {
    if (currency) counts.set(currency, (counts.get(currency) ?? 0) + 1);
  }
  let best: string | null = null;
  for (const [currency, count] of counts) {
    if (best === null || count > (counts.get(best) ?? 0)) best = currency;
  }
  return best;
}

/** "Type", "Transaction Type", "Dr/Cr", "Debit/Credit", "Direction": a header a side column goes by. */
const SIDE_HEADER =
  /^(?:(?:transaction\s+)?type|direction|(?:dr|cr|debit|credit|d|c)\s*\/\s*(?:dr|cr|debit|credit|d|c))$/;

/**
 * The column that gives an unsigned amount its side (#1133): its header is one
 * a side column goes by and every value it holds is a side ("debit", "DR").
 * A "Type" column of POS, ATM and Transfer is none, nor is an empty one.
 */
export function sideColumn(headers: string[], rows: unknown[][]): number | undefined {
  const index = headers.findIndex((header, column) => {
    if (!SIDE_HEADER.test(header)) return false;
    const values = rows.map(row => String(row[column] ?? '').trim()).filter(Boolean);
    return values.length > 0 && values.every(value => amountSide(value) !== null);
  });
  return index === -1 ? undefined : index;
}
