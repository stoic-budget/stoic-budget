import type { ReceiptRestoreResult } from '@/app/lib/contracts';

export type RestoreNoticeLabels = {
  restored: string;
  expenseBack: string;
  expenseAlreadyBack: string;
  expenseAlreadyUndone: string;
  /** Has a `{reason}` placeholder. */
  expenseNotRestored: string;
  statementBack: string;
  possibleDuplicate: string;
};

/**
 * What a restore did, in the person's words: the receipt is back, and for each
 * expense its delete took, whether it came back, was already back, was left out
 * on purpose or could not be put back (the reason is the server's error code,
 * translated by `reasonText`). It never says an expense returned unless it did.
 * `needsAttention` is any expense that stayed deleted or may be a duplicate.
 */
export function restoreNotice(
  result: ReceiptRestoreResult,
  labels: RestoreNoticeLabels,
  reasonText: (code: string) => string,
): { lines: string[]; needsAttention: boolean } {
  const lines = [labels.restored];
  let needsAttention = false;
  for (const expense of result.expenses) {
    if (expense.status === 'restored') lines.push(labels.expenseBack);
    else if (expense.status === 'already_back') lines.push(labels.expenseAlreadyBack);
    else if (expense.status === 'already_undone') {
      lines.push(labels.expenseAlreadyUndone);
      needsAttention = true;
    } else {
      const reason = expense.reason ? reasonText(expense.reason) : '';
      // Without a reason the label's trailing colon goes too.
      const line = labels.expenseNotRestored.replace('{reason}', reason).trim();
      lines.push(reason ? line : line.replace(/\s*[:：]$/, ''));
      needsAttention = true;
    }
    if (expense.possibleDuplicateOf) {
      lines.push(labels.possibleDuplicate);
      needsAttention = true;
    }
  }
  if (result.statementRestored) lines.push(labels.statementBack);
  return { lines, needsAttention };
}
