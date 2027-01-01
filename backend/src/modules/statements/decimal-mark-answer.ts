import type { Statement } from '../../entities/statement.entity';
import type { DecimalMark } from '../entity-imports/apps/app-amounts';

export type { DecimalMark };

/**
 * A statement about to be read again: no totals, no category, no period, and
 * in its parsing details nothing but the decimal mark chosen for its three-decimal
 * figures, the branch its upload named and whether a bank feed brought the file
 * in. The answer is the file's, not its account's, and a later re-read without
 * one keeps it.
 */
export function unreadFields(
  statement: Pick<Statement, 'parsingDetails'>,
  chosen?: DecimalMark,
): Pick<
  Statement,
  | 'totalTransactions'
  | 'totalDebit'
  | 'totalCredit'
  | 'categoryId'
  | 'parsingDetails'
  | 'statementDateFrom'
  | 'statementDateTo'
> {
  const decimalMark = chosen ?? statement.parsingDetails?.decimalMark;
  const bankSync = statement.parsingDetails?.bankSync === true;
  const uploadBranchId = statement.parsingDetails?.uploadBranchId;
  const kept = {
    ...(decimalMark && { decimalMark }),
    ...(uploadBranchId && { uploadBranchId }),
    ...(bankSync && { bankSync }),
  };
  return {
    totalTransactions: 0,
    totalDebit: 0,
    totalCredit: 0,
    categoryId: null,
    statementDateFrom: null,
    statementDateTo: null,
    parsingDetails: Object.keys(kept).length > 0 ? kept : null,
  };
}
