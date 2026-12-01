import apiClient from '@/app/lib/api';
import type { ContractInput } from '@/app/lib/query-fn-schema';
import { getDeleteEndpoint, type StatementLike } from '../StatementsListView.utils';

type DeleteTexts = { confirmDelete: string; expensesGo: string; askExpenses: string };

const countOf = (items: StatementLike[], kind: StatementLike['expenseOnDelete']) =>
  items.filter(item => item.expenseOnDelete === kind).length;

/**
 * Asks before the selected documents go, saying how many expenses go with
 * their receipts. Receipts approved before the app kept whether approval
 * booked their expense get a second question. Answers null when cancelled,
 * else whether those older receipts' expenses go too.
 */
export function confirmDocumentsDelete(
  items: StatementLike[],
  text: DeleteTexts,
): { withExpense: boolean } | null {
  const going = countOf(items, 'deleted');
  const asking = countOf(items, 'ask');
  const message = text.confirmDelete.replace('{count}', String(items.length));
  const expenses = text.expensesGo.replace('{count}', String(going));
  if (!window.confirm(going > 0 ? `${message}\n\n${expenses}` : message)) {
    return null;
  }
  const withExpense =
    asking > 0 && window.confirm(text.askExpenses.replace('{count}', String(asking)));
  return { withExpense };
}

/** Deletes one document; an older receipt's expense goes only when the person said so. */
export function deleteDocument(statement: StatementLike, withExpense: boolean) {
  const params = { withExpense: true } satisfies ContractInput<'ReceiptDeleteQuery'>;
  return apiClient.delete(
    getDeleteEndpoint(statement),
    withExpense && statement.expenseOnDelete === 'ask' ? { params } : undefined,
  );
}
