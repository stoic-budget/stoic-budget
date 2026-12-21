import type { UpdateTransactionBody } from '../../../contracts';
import {
  type Transaction,
  TransactionCategorySource,
  TransactionType,
} from '../../../entities/transaction.entity';

/**
 * What a person decides on a row stays decided: re-classification and rules
 * leave it alone.
 * - A category they pick. Moving in or out of `Private` is not such a pick: it
 *   would overwrite the reason the row was categorised the way it was, which
 *   the owner still needs.
 * - Counting the row in budgets or leaving it out, either way; counting a
 *   crypto row as income or spending or not is the same choice. Counting it
 *   brings it back into budgets (it would count nowhere otherwise), and leaving
 *   it out of budgets stops counting it, so the two never disagree. Sending the
 *   tick it already has is no choice: rules may still leave the row out.
 */
export function markChoicesByHand(
  transaction: Transaction,
  update: Pick<
    UpdateTransactionBody,
    'categoryId' | 'excludedFromBudgets' | 'countsAsFlow' | 'movedToOwnAccount' | 'ownAccountName'
  >,
  {
    previousCategoryId,
    movedForPrivacy,
    before,
  }: {
    previousCategoryId: string | null;
    movedForPrivacy: boolean;
    before: Pick<
      Transaction,
      'countsAsFlow' | 'excludedFromBudgets' | 'movedToOwnAccount' | 'ownAccountName'
    >;
  },
): void {
  if (
    !movedForPrivacy &&
    update.categoryId !== undefined &&
    update.categoryId !== previousCategoryId
  ) {
    transaction.categorySource = update.categoryId ? TransactionCategorySource.MANUAL : null;
    transaction.categoryReason = null;
  }
  markOwnAccountMove(transaction, update, before);
  if (update.countsAsFlow === true) {
    transaction.excludedFromBudgets = false;
  } else if (update.excludedFromBudgets === true && update.countsAsFlow === undefined) {
    transaction.countsAsFlow = false;
  }
  if (
    update.excludedFromBudgets !== undefined ||
    update.movedToOwnAccount !== undefined ||
    tickChanges(update.countsAsFlow, before)
  ) {
    transaction.budgetsSetByHand = true;
  }
}

/** Whether a sent tick changes the row: its own value, or "left out" that ticking clears. */
function tickChanges(
  countsAsFlow: boolean | undefined,
  before: Pick<Transaction, 'countsAsFlow' | 'excludedFromBudgets'>,
): boolean {
  return (
    countsAsFlow !== undefined &&
    (countsAsFlow !== before.countsAsFlow || (countsAsFlow && before.excludedFromBudgets))
  );
}

/**
 * Money moved to an own account the app does not track is out of every income
 * and spending figure the way a row left out of budgets is, so marking it sets
 * both; undoing it counts the row again. Counting the row in budgets by hand
 * (the budget switch, a crypto row's tick) undoes the move too, so the row is
 * never both "moved" and counted.
 */
function markOwnAccountMove(
  transaction: Transaction,
  update: Pick<
    UpdateTransactionBody,
    'excludedFromBudgets' | 'countsAsFlow' | 'movedToOwnAccount' | 'ownAccountName'
  >,
  before: Pick<Transaction, 'movedToOwnAccount' | 'ownAccountName'>,
): void {
  if (update.movedToOwnAccount === true) {
    transaction.movedToOwnAccount = true;
    transaction.ownAccountName = update.ownAccountName?.trim() || null;
    transaction.excludedFromBudgets = true;
    transaction.countsAsFlow = false;
    return;
  }
  // Nothing was moved and nothing is being moved: a stray name or "undo" changes nothing,
  // least of all a row left out of budgets by hand.
  if (!before.movedToOwnAccount) {
    transaction.movedToOwnAccount = false;
    transaction.ownAccountName = null;
    return;
  }
  const leftExpense = transaction.transactionType !== TransactionType.EXPENSE;
  if (
    update.movedToOwnAccount === false ||
    update.excludedFromBudgets === false ||
    update.countsAsFlow === true ||
    leftExpense
  ) {
    // A row that stopped being an expense was left out only for the move.
    if (update.movedToOwnAccount === false || leftExpense) {
      transaction.excludedFromBudgets = false;
    }
    transaction.movedToOwnAccount = false;
    transaction.ownAccountName = null;
    return;
  }
  transaction.movedToOwnAccount = true;
  transaction.ownAccountName =
    update.ownAccountName === undefined
      ? before.ownAccountName
      : update.ownAccountName?.trim() || null;
}
