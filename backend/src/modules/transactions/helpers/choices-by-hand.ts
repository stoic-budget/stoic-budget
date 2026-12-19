import type { UpdateTransactionBody } from '../../../contracts';
import { type Transaction, TransactionCategorySource } from '../../../entities/transaction.entity';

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
  update: Pick<UpdateTransactionBody, 'categoryId' | 'excludedFromBudgets' | 'countsAsFlow'>,
  {
    previousCategoryId,
    movedForPrivacy,
    before,
  }: {
    previousCategoryId: string | null;
    movedForPrivacy: boolean;
    before: Pick<Transaction, 'countsAsFlow' | 'excludedFromBudgets'>;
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
  if (update.countsAsFlow === true) {
    transaction.excludedFromBudgets = false;
  } else if (update.excludedFromBudgets === true && update.countsAsFlow === undefined) {
    transaction.countsAsFlow = false;
  }
  if (update.excludedFromBudgets !== undefined || tickChanges(update.countsAsFlow, before)) {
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
