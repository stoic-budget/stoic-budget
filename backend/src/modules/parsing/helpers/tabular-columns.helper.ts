import type { ParseCheck, ParsedTransaction } from '../interfaces/parsed-statement.interface';
import { amountSide, isSideLetter, tabularAmount } from './tabular-amount.helper';

type ColumnMapping = Record<string, number>;

/**
 * A plain export ("Date, Description, Amount") has no payee column: its
 * description is who was paid. Without this every row would read "Unknown".
 * A purpose column (Назначение, Purpose) stays a purpose.
 */
export function descriptionAsPayee(
  headers: string[],
  found: ColumnMapping,
  rows: unknown[][] = [],
): ColumnMapping {
  const mapping = descriptionOverDetails(headers, found, rows);
  const index = mapping.purpose;
  if (mapping.counterparty !== undefined || index === undefined) return mapping;
  if (!/description|описание/i.test(headers[index] ?? '')) return mapping;
  const { purpose: _purpose, ...rest } = mapping;
  return { ...rest, counterparty: index };
}

/**
 * The columns of a table read without a known bank layout, the same for CSV and
 * XLSX (#1775): the guessed mapping, a side column read as nothing else ("Debit/
 * Credit" is no money column, "Transaction Type" no purpose, #1133), and a lone
 * Description read as the payee.
 */
export function settleColumns(
  headers: string[],
  rows: unknown[][],
  guessed: ColumnMapping,
  mapColumns: (headers: string[]) => ColumnMapping,
  readsDate: (cell: unknown) => boolean,
): ColumnMapping {
  const side = sideColumn(headers, rows, guessed, readsDate);
  const mapping =
    side === undefined
      ? guessed
      : {
          ...mapColumns(headers.map((header, index) => (index === side ? '' : header))),
          direction: side,
        };
  return descriptionAsPayee(headers, mapping, rows);
}

const DIRECTION_WORDS = /^(debit|credit|check|cheque|dslip|deposit)$/i;

/**
 * "Details" ahead of "Description" is, in several banks' exports (Chase checking),
 * a column of direction words (DEBIT / CREDIT / CHECK / DSLIP); the description is the
 * text (#1575). Decided by the cells: a Details column that carries text stays the purpose.
 */
function descriptionOverDetails(
  headers: string[],
  mapping: ColumnMapping,
  rows: unknown[][],
): ColumnMapping {
  const details = mapping.purpose ?? -1;
  if (headers[details]?.trim().toLowerCase() !== 'details') return mapping;
  const description = headers.findIndex(header => /description|описание/i.test(header));
  const cells = rows.map(row => String(row[details] ?? '').trim()).filter(Boolean);
  const onlyDirections = cells.length > 0 && cells.every(cell => DIRECTION_WORDS.test(cell));
  return description < 0 || !onlyDirections ? mapping : { ...mapping, purpose: description };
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

/** "Credit Limit", "Available Credit", "Debit Card": they name a side but hold no money of the row. */
export const NOT_A_SIDE_HEADER = /limit|available|\bcard\b/;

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

/** A plus written before a figure ("+100.00", "€ +5"): the file signs its amounts. */
const PLUS_SIGN = /(^|[^\w])\+\s*\d/;

/**
 * Whether the file says which rows are money in and which money out (#1133).
 * It applies to a single Amount column whose side no column, no bank layout
 * (`layoutSide`) and no written plus in its cells (`amountCells`) gives: there
 * only a minus tells, and an unsigned amount is read as money in. With not one
 * row of money out the file never said, and the failed check holds the
 * statement for a person to look at. A passed check marks a sign-only column,
 * which `cardSides` looks at again once the account is known.
 */
export function amountSidesCheck(
  mapping: ColumnMapping,
  transactions: Pick<ParsedTransaction, 'debit' | 'credit'>[],
  amountCells: unknown[],
  layoutSide?: 'debit' | 'credit',
): ParseCheck | null {
  const { amount, debit, credit, direction } = mapping;
  const sideGiven =
    [debit, credit, direction, layoutSide].some(value => value !== undefined) ||
    amountCells.some(cell => PLUS_SIGN.test(String(cell ?? '')));
  const moved = transactions.filter(row => row.debit || row.credit);
  if (amount === undefined || sideGiven || moved.length === 0) {
    return null;
  }
  return { code: 'amount_sides', passed: moved.some(row => row.debit) };
}

/** Rows of money out and rows of money in. */
export function sideCounts(rows: Pick<ParsedTransaction, 'debit' | 'credit'>[]): {
  debitRows: number;
  creditRows: number;
} {
  return {
    debitRows: rows.filter(row => row.debit).length,
    creditRows: rows.filter(row => !row.debit && row.credit).length,
  };
}

/** Fewer rows than this say too little to judge a card's month by. */
const CARD_MIN_ROWS = 3;

/** Money within a cent is the same money: a tie says nothing. */
const CENT = 0.01;

/**
 * A card's export prints purchases positive and the payment negative (#1133):
 * read by sign, the purchases come out as money in. On a credit-card account a
 * sign-only Amount column (a passed `amount_sides` check) whose money in
 * outweighs its money out, over at least three rows, may be such a file: it is
 * held too, the check saying so with `side: 'credits'`. Amounts, not rows: a
 * card month with one big purchase and a refund and a payment is not held.
 */
export function cardSides(
  checks: ParseCheck[] | undefined,
  accountType: string | undefined,
  rows: Pick<ParsedTransaction, 'debit' | 'credit'>[],
): ParseCheck[] | undefined {
  if (accountType !== 'credit_card' || !checks?.some(check => check.code === 'amount_sides')) {
    return checks;
  }
  const moved = rows.filter(row => row.debit || row.credit);
  const moneyIn = moved.reduce((sum, row) => sum + (row.debit ? 0 : (row.credit ?? 0)), 0);
  const moneyOut = moved.reduce((sum, row) => sum + (row.debit ?? 0), 0);
  const mayBeInverted = moved.length >= CARD_MIN_ROWS && moneyIn > moneyOut + CENT;
  return checks.map(check =>
    check.code === 'amount_sides' && check.passed && mayBeInverted
      ? { code: 'amount_sides', passed: false, detail: { side: 'credits' } }
      : check,
  );
}
