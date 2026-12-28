import type { PdfTextRow } from '../../../common/utils/pdf-parser.util';
import type { LayoutTransaction } from './pdf-layout-table.helper';
import { parseStatementAmount } from './statement-amount.helper';

/** A figure and the side written after it, glued on or not: "2,500.00 Cr", "3,193.31Cr". */
const MARKED_FIGURE = /(?<![\d*.,])(\d{1,3}(?:[, ]\d{3})+[.,]\d{2}|\d+[.,]\d{2})\s?(Cr|Dr)?\b/gi;

type Mark = 'cr' | 'dr' | null;
type Figure = { value: number; mark: Mark };

/** The figures of a printed line, each with its side when it has one. */
function figures(row: PdfTextRow): Figure[] {
  return Array.from(row.text.matchAll(MARKED_FIGURE), match => ({
    value: Math.abs(parseStatementAmount(match[1].replace(/ /g, '')) ?? Number.NaN),
    mark: (match[2]?.toLowerCase() as Mark) ?? null,
  }));
}

/** Where the figure printed for `value` is on the line, from `after` on; -1 when it is not. */
const indexOf = (found: Figure[], value: number | undefined, after = 0): number =>
  value === undefined
    ? -1
    : found.findIndex((figure, index) => index >= after && figure.value === Math.abs(value));

/**
 * The marks of a row's amount and balance. The balance is printed after the
 * amount, so it is looked for after the amount's figure first: when the two are
 * equal ("50.00   50.00 Cr") each keeps its own mark (#1825), and a column after
 * the balance (FNB's bank charges) is never taken for it.
 */
function marksOf(found: Figure[], row: LayoutTransaction): { amount?: Mark; balance?: Mark } {
  const amountAt = indexOf(found, row.amount);
  const afterAmount = amountAt < 0 ? -1 : indexOf(found, row.balance, amountAt + 1);
  const balanceAt = afterAmount < 0 ? indexOf(found, row.balance) : afterAmount;
  return {
    amount: amountAt < 0 ? undefined : found[amountAt].mark,
    balance: balanceAt < 0 ? undefined : found[balanceAt].mark,
  };
}

/**
 * Statements that write "Cr" after money in and nothing after money out
 * (South African banks: "206.69", "2,500.00 Cr"; balances "3,193.31 Cr" and,
 * overdrawn, "51.14"). When a column marks some figures "Cr" and none "Dr",
 * an unmarked figure of it is a debit. A statement that marks both sides, or
 * neither, is left as read.
 */
export function withCreditMarks(
  rows: PdfTextRow[],
  transactions: LayoutTransaction[],
): LayoutTransaction[] {
  const lineOf = (row: LayoutTransaction) =>
    rows.find(line => row.at && line.page === row.at.page && line.y === row.at.y);
  const marks = transactions.map(row => {
    const line = lineOf(row);
    return marksOf(line ? figures(line) : [], row);
  });
  const creditOnly = (side: 'amount' | 'balance') =>
    marks.some(mark => mark[side] === 'cr') && !marks.some(mark => mark[side] === 'dr');
  const [amounts, balances] = [creditOnly('amount'), creditOnly('balance')];
  if (!(amounts || balances)) {
    return transactions;
  }
  const signed = (value: number | undefined, mark: Mark | undefined) =>
    value === undefined || mark === undefined
      ? value
      : mark === 'cr'
        ? Math.abs(value)
        : -Math.abs(value);
  return transactions.map((row, index) => ({
    ...row,
    ...(amounts && row.amount !== undefined && { amount: signed(row.amount, marks[index].amount) }),
    ...(balances &&
      row.balance !== undefined && { balance: signed(row.balance, marks[index].balance) }),
  }));
}
