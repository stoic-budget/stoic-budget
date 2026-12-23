import { type Transaction, TransactionCategorySource } from '../../../entities/transaction.entity';

/**
 * Whether a person stands behind the row's category: they picked it, or a rule
 * they wrote put it there. A category with no recorded source predates source
 * tracking and is treated as decided too, since nobody can tell otherwise.
 * A private row's category is decided as well: it is the workspace's Private
 * one, which its owner chose by hiding the row, and the one it hides is theirs.
 * Anything else (the importer's fallback, the model, a payee default) may be
 * replaced by better information.
 */
export function hasDecidedCategory(
  transaction: Pick<Transaction, 'categoryId' | 'categorySource'> &
    Partial<Pick<Transaction, 'isPrivate'>>,
): boolean {
  if (!transaction.categoryId) {
    return false;
  }
  if (transaction.isPrivate) {
    return true;
  }
  return (
    transaction.categorySource === null ||
    transaction.categorySource === undefined ||
    transaction.categorySource === TransactionCategorySource.MANUAL ||
    transaction.categorySource === TransactionCategorySource.RULE
  );
}

/**
 * Whether a rule run on old rows leaves the row's category alone: a person
 * picked it, approved it in Review as it was suggested, or a filed tax return
 * holds the row. An approved row with no category, or still in Uncategorized,
 * still gets one. A category a rule set follows the rules, approved or not:
 * a rule the person ranked above refiles it (#1814), and one ranked below is
 * stopped by the rule ordering itself, not here.
 */
export function keepsCategoryOnRerun(
  transaction: Pick<Transaction, 'categoryId' | 'categorySource' | 'isVerified' | 'taxLocked'> &
    Partial<Pick<Transaction, 'isPrivate'>>,
): boolean {
  if (transaction.taxLocked) {
    return true;
  }
  const source = transaction.categorySource;
  if (source === TransactionCategorySource.RULE && !transaction.isPrivate) {
    return false;
  }
  return (
    hasDecidedCategory(transaction) ||
    (Boolean(transaction.isVerified) &&
      Boolean(transaction.categoryId) &&
      // Uncategorized, the importer's fallback, is no category anyone approved.
      source !== TransactionCategorySource.DEFAULT)
  );
}
