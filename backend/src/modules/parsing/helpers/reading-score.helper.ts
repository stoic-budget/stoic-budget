import type { ParsedStatement } from '../interfaces/parsed-statement.interface';
import { validateParsedStatement } from './statement-validation.helper';

/** Checks a changed layout breaks: a reading failing one is no good reading. */
const FORMAT_CHECKS = new Set(['balance_chain', 'printed_totals', 'section_totals']);
/** Figures this close are one, in the statement's money. */
const CENT = 0.01;

type Read = Pick<ParsedStatement, 'transactions' | 'checks'> & {
  metadata?: Pick<ParsedStatement['metadata'], 'balanceStart' | 'balanceEnd'>;
};

/** Whether the rows lead past the printed closing balance, or fall short of it. */
export function missesClosing({ transactions, metadata = {} }: Read): boolean {
  return validateParsedStatement(metadata, transactions, { tolerance: CENT }).reasonCodes.includes(
    'balance_mismatch',
  );
}

/**
 * How good a reading is: 0 without rows, 1 with rows the statement's own
 * figures find wrong (the running balance, the printed totals, the way from
 * the opening balance to the closing one), 2 otherwise.
 */
export function readingScore(parsed: Read): number {
  if (parsed.transactions.length === 0) {
    return 0;
  }
  const broken = (parsed.checks ?? []).some(
    check => !check.passed && FORMAT_CHECKS.has(check.code),
  );
  return broken || missesClosing(parsed) ? 1 : 2;
}
export const GOOD_READING = 2;

/** Whether the statement prints figures to hold the rows to, and the rows agree with them all. */
export function addsUp(parsed: Read): boolean {
  const { balanceStart, balanceEnd } = parsed.metadata ?? {};
  const isHeld =
    (balanceStart != null && balanceEnd != null) ||
    (parsed.checks ?? []).some(check => FORMAT_CHECKS.has(check.code));
  return isHeld && readingScore(parsed) === GOOD_READING;
}
