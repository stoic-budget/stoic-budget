import type { ParsedTransaction } from '../interfaces/parsed-statement.interface';
import type { RowRule } from './pdf-layout-row-date.helper';
import { withSidesFromBalances } from './pdf-layout-swapped-sides.helper';
import type { LayoutTransaction } from './pdf-layout-table.helper';
import { oldestFirst, toParsedTransactions } from './pdf-layout-transactions.helper';
import { checkBalanceChain, checkPrintedTotals } from './statement-checks.helper';
import { detectNumericDateOrder } from './statement-date.helper';
import {
  findStatementAnchor,
  findStatementBalances,
  findStatementTotals,
  isCreditCardStatement,
} from './statement-metadata.helper';

/** The row rules a statement is read under, the usual one first. */
export const ROW_RULES: RowRule[] = ['dated', 'strict', 'money', 'above'];

/** How a reading stands against the statement's own figures. */
interface Standing {
  /** Checks it fails. */
  failed: number;
  /** How far from the printed closing balance its rows end; 0 when nothing is printed to hold them to. */
  gap: number;
  /** Whether the statement prints anything to hold it to: balances, totals, a running balance. */
  held: boolean;
}

function standing(rows: LayoutTransaction[], text: string): Standing {
  const order = detectNumericDateOrder(rows.map(row => row.dateText)) ?? 'dmy';
  const isCard = isCreditCardStatement(text);
  const parsed = toParsedTransactions(rows, order, findStatementAnchor(text, order), '', isCard);
  const balances = findStatementBalances(text, order);
  const gap = closingGap(parsed, balances);
  const checks = [
    checkBalanceChain(rows, isCard),
    checkPrintedTotals(findStatementTotals(text, order), parsed),
  ].filter(check => check !== null);
  const failed = checks.filter(check => !check.passed).length;
  const held = checks.length > 0 || (balances.start != null && balances.end != null);
  return { failed: failed + (gap < CENT / 2 ? 0 : 1), gap, held };
}

const CENT = 0.01;

function closingGap(
  rows: ParsedTransaction[],
  { start, end }: { start?: number | null; end?: number | null },
): number {
  if (typeof start !== 'number' || typeof end !== 'number') {
    return 0;
  }
  const net = rows.reduce((sum, row) => sum + (row.credit ?? 0) - (row.debit ?? 0), 0);
  // What a card owes rises by money out.
  return Math.min(...[net, -net].map(moved => Math.abs(start + moved - end)));
}

/** Whether the statement's figures hold the reading, and it fails none of them. */
export function isHeldGood(rows: LayoutTransaction[], text: string): boolean {
  const { held, failed } = standing(rows, text);
  return rows.length > 0 && held && failed === 0;
}

/**
 * How many of the statement's own checks a reading fails: the running
 * balance printed on its rows, the printed sums of money in and out, and the
 * way from the opening balance to the closing one. A check the statement
 * gives nothing for fails nothing.
 */
export const failedChecks = (rows: LayoutTransaction[], text: string): number =>
  standing(rows, text).failed;

/** Money out read as money in, and the other way round. */
const swapSides = ({ debit, credit, ...row }: LayoutTransaction): LayoutTransaction => ({
  ...row,
  ...(credit !== undefined && { debit: credit }),
  ...(debit !== undefined && { credit: debit }),
});

/** More than this share of the rows must have moved the balance by their own sum. */
const EXPLAINED_SHARE = 0.5;

/**
 * The readings, each one whose single amount column prints no sign signed by
 * the running balance beside it: the balance falls by money out. A card's
 * balance is what is owed and rises by it, unless the card prints it below
 * zero. Where most rows' balance moved by
 * neither side, the unsigned reading is kept beside, for the checks to choose
 * (pickByChecks).
 */
export function withSidesTried(
  readings: LayoutTransaction[][],
  text: string,
): LayoutTransaction[][] {
  const isCard = isCreditCardStatement(text);
  const tried = readings.map(rows => {
    const isBare = rows.every(
      row => row.amount !== undefined && row.amount >= 0 && !row.plusMarked,
    );
    if (!(isBare && rows.some(row => row.balance !== undefined))) {
      return [rows];
    }
    const order = detectNumericDateOrder(rows.map(row => row.dateText)) ?? 'dmy';
    const opening = findStatementBalances(text, order).start ?? undefined;
    const ordered = oldestFirst(rows, order);
    // What a card owes, printed above zero, falls by money in: the sides an account's balance
    // would give, swapped. Printed below zero, it moves as an account's does.
    const sided = withSidesFromBalances(ordered, opening);
    const balances = rows.flatMap(row => (row.balance === undefined ? [] : [row.balance]));
    const owesAboveZero = balances.filter(balance => balance > 0).length * 2 > balances.length;
    const fromBalance = isCard && owesAboveZero ? sided.map(swapSides) : sided;
    const signed = ordered === rows ? fromBalance : [...fromBalance].reverse();
    const explained = signed.filter(row => row.amount === undefined).length;
    if (explained <= rows.length * EXPLAINED_SHARE) {
      return [rows, signed];
    }
    return [signed];
  });
  return [
    ...tried.map(([first]) => first),
    ...tried.flatMap(([, signed]) => (signed ? [signed] : [])),
  ];
}

/** A reading this many times nearer the closing balance is the better one of two that miss it. */
const MUCH_NEARER = 10;

/**
 * The reading the checks agree with best: fewest failed checks, then the one
 * that all but reaches the closing balance, the usual rule on a tie. Where
 * the usual rule reads nothing, another's rows count only when the
 * statement prints figures to hold them to (balances, totals) and they
 * agree, or when reading nothing disagrees with those figures too: a note
 * with a sum ("Your overdraft limit 500.00") is no row. So a layout the usual rule
 * misreads is read right by another without a rule written for it, and one
 * it reads right stays as it was.
 */
export function pickByChecks(readings: LayoutTransaction[][], text: string): LayoutTransaction[] {
  let best = readings[0];
  let known = standing(best, text);
  for (const reading of readings.slice(1)) {
    if (reading.length === 0) {
      continue;
    }
    const now = standing(reading, text);
    if (best.length === 0 && !(now.held && (now.failed === 0 || known.failed > 0))) {
      continue;
    }
    const isBetter =
      now.failed < known.failed ||
      (now.failed === known.failed && now.gap * MUCH_NEARER < known.gap);
    if (best.length === 0 || isBetter) {
      best = reading;
      known = now;
    }
  }
  return best;
}
