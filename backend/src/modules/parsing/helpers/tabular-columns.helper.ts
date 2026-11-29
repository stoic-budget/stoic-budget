import type { ParsedTransaction } from '../interfaces/parsed-statement.interface';
import { amountSide, tabularAmount } from './tabular-amount.helper';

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

/** Headers a side column goes by: Type, Dr/Cr, Debit/Credit (Indicator), Direction, Тип, Tipo, Soll/Haben. */
const SIDE_HEADER = new RegExp(
  [
    '(?:transaction\\s+)?type',
    'тип',
    'tipo',
    'direction',
    '(?:dr|cr|debit|credit|d|c)\\s*\\/\\s*(?:dr|cr|debit|credit|d|c)(?:\\s+indicator)?',
    'soll\\s*\\/\\s*haben',
  ]
    .map(header => `^${header}$`)
    .join('|'),
);

/**
 * A row the side column is judged by: one that reads as a transaction, with a
 * date cell that holds a figure and an amount. A total, a "Generated on" footer
 * or a note says nothing about the column.
 */
const isTransactionRow = (row: unknown[], mapping: ColumnMapping): boolean =>
  mapping.date !== undefined &&
  mapping.amount !== undefined &&
  /\d/.test(String(row[mapping.date] ?? '')) &&
  !!tabularAmount(row[mapping.amount]);

/**
 * The column that gives an unsigned amount its side (#1133): its header is one
 * a side column goes by and on every transaction row it says a side ("debit",
 * "DR", "S"). A "Type" column of POS, ATM and Transfer is none, nor is an empty one.
 */
export function sideColumn(
  headers: string[],
  rows: unknown[][],
  mapping: ColumnMapping,
): number | undefined {
  const transactions = rows.filter(row => isTransactionRow(row, mapping));
  const index = headers.findIndex(
    (header, column) =>
      SIDE_HEADER.test(header) &&
      transactions.length > 0 &&
      transactions.every(row => amountSide(row[column]) !== null),
  );
  return index === -1 ? undefined : index;
}
