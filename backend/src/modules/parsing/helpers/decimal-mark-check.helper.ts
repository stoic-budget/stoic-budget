import { minorUnitsOf } from '../../../contracts/common/currency-minor-units';
import type { DecimalMark } from '../../entity-imports/apps/app-amounts';
import type { ParseCheck, ParsedTransaction } from '../interfaces/parsed-statement.interface';
import { threeDecimalReading } from './tabular-amount.helper';

/** How a table file's three-decimal figures are read, and a figure to ask about when it is a guess. */
export interface DecimalMarkChoice {
  decimalMark: DecimalMark;
  /** Set when no figure said the mark for sure: "1,500" may be 1.5 or 1,500 (#1139). */
  askAbout?: string;
}

/** The mark the person chose, else the one the file's figures vote for. */
export function chooseDecimalMark(cells: unknown[], chosen?: DecimalMark): DecimalMarkChoice {
  if (chosen) {
    return { decimalMark: chosen };
  }
  const { mark, sure, example } = threeDecimalReading(cells);
  return { decimalMark: mark, askAbout: sure ? undefined : example };
}

/**
 * The question of a three-decimal file whose figures leave the decimal mark
 * open: raised only when a row is in such a currency and a figure has one mark
 * before exactly three digits. A two-decimal currency reads "1,500" as 1,500
 * whatever the file says, so nothing is asked there.
 */
export function decimalMarkCheck(
  askAbout: string | undefined,
  transactions: Pick<ParsedTransaction, 'debit' | 'credit' | 'currency'>[],
  accountCurrency?: string,
): ParseCheck | null {
  const threeDecimal = transactions.some(
    row => (row.debit || row.credit) && minorUnitsOf(row.currency || accountCurrency) > 2,
  );
  return askAbout && threeDecimal
    ? { code: 'decimal_mark', passed: false, detail: { example: askAbout } }
    : null;
}
