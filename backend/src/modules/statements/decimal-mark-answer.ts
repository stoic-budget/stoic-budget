import type { Statement } from '../../entities/statement.entity';
import type { DecimalMark } from '../entity-imports/apps/app-amounts';

export type { DecimalMark };

/**
 * A statement about to be read again: no totals, no category, and in its
 * parsing details nothing but the decimal mark chosen for its three-decimal
 * figures and whether a bank feed brought the file in. The answer is the
 * file's, not its account's, and a later re-read without one keeps it.
 */
export function unreadFields(
  statement: Pick<Statement, 'parsingDetails'>,
  chosen?: DecimalMark,
): Pick<
  Statement,
  'totalTransactions' | 'totalDebit' | 'totalCredit' | 'categoryId' | 'parsingDetails'
> {
  const decimalMark = chosen ?? statement.parsingDetails?.decimalMark;
  const bankSync = statement.parsingDetails?.bankSync === true;
  return {
    totalTransactions: 0,
    totalDebit: 0,
    totalCredit: 0,
    categoryId: null,
    parsingDetails:
      decimalMark || bankSync
        ? { ...(decimalMark && { decimalMark }), ...(bankSync && { bankSync }) }
        : null,
  };
}
