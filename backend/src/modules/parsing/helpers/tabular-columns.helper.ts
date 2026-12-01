import type { ParseCheck, ParsedTransaction } from '../interfaces/parsed-statement.interface';
import { amountSide, isSideLetter, tabularAmount } from './tabular-amount.helper';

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

/** A total or balance line: its date cell starts with the word ("Total 2026", "Saldo"). */
export const SUMMARY_LINE =
  /^\s*(total|balance|saldo|summe|итог|сальдо|остаток|всего)(?![\p{L}])/iu;

/**
 * The column that gives an unsigned amount its side (#1133): its header is one
 * a side column goes by and on every transaction row it says a side ("debit",
 * "DR", "S"). A transaction row is one whose date reads (`readsDate`, the
 * parser's own reader), that is no total, and that has an amount: a total, a
 * footer or a note says nothing about the column. A "Type" column of POS, ATM
 * and Transfer is none, nor is an empty one. Letters ("C", "S") beside signed
 * amounts are none either: a sign is the side there, and "C" may mean card.
 */
export function sideColumn(
  headers: string[],
  rows: unknown[][],
  mapping: ColumnMapping,
  readsDate: (cell: unknown) => boolean,
): number | undefined {
  const { date, amount } = mapping;
  if (date === undefined || amount === undefined) return undefined;
  const transactions = rows.filter(
    row =>
      !SUMMARY_LINE.test(String(row[date] ?? '')) &&
      readsDate(row[date]) &&
      !!tabularAmount(row[amount]),
  );
  const signed = transactions.some(row => (tabularAmount(row[amount]) ?? 0) < 0);
  const index = headers.findIndex(
    (header, column) =>
      SIDE_HEADER.test(header) &&
      transactions.length > 0 &&
      transactions.every(row => amountSide(row[column]) !== null) &&
      !(signed && transactions.every(row => isSideLetter(row[column]))),
  );
  return index === -1 ? undefined : index;
}

/**
 * Whether the file says which rows are money in and which money out (#1133).
 * It applies to a single Amount column whose side no column and no bank layout
 * (`layoutSide`) gives: there only a sign tells, and an unsigned amount is read
 * as money in. With not one row of money out the file never said, and the
 * failed check holds the statement for a person to look at.
 */
export function amountSidesCheck(
  mapping: ColumnMapping,
  transactions: Pick<ParsedTransaction, 'debit' | 'credit'>[],
  layoutSide?: 'debit' | 'credit',
): ParseCheck | null {
  const { amount, debit, credit, direction } = mapping;
  const sideGiven = [debit, credit, direction, layoutSide].some(value => value !== undefined);
  const moved = transactions.filter(row => row.debit || row.credit);
  if (amount === undefined || sideGiven || moved.length === 0) {
    return null;
  }
  return { code: 'amount_sides', passed: moved.some(row => row.debit) };
}
