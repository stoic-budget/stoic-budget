import apiClient from '@/app/lib/api';
import { getApiErrorStatus } from '@/app/lib/api-error';
import type { ContractInput } from '@/app/lib/query-fn-schema';
import { getDeleteEndpoint, type StatementLike } from '../StatementsListView.utils';

/**
 * The selected documents waiting for the delete dialog, with how many of
 * their receipts take the expense approval booked (`booked`) and how many
 * were approved before the app kept that (`older`): only those get the
 * choice to keep their expense. `copies`: rows in other documents that copy
 * rows of these and count in their place while these are in the trash.
 */
export type DeleteDocumentsPlan = {
  items: StatementLike[];
  booked: number;
  older: number;
  copies?: number;
};

export function planDocumentsDelete(items: StatementLike[]): DeleteDocumentsPlan {
  const count = (kind: StatementLike['expenseOnDelete']) =>
    items.filter(item => item.expenseOnDelete === kind).length;
  return { items, booked: count('deleted'), older: count('ask') };
}

/** Deletes one document; an older receipt's expense goes only when the person said so. */
export function deleteDocument(statement: StatementLike, withExpense: boolean) {
  const params = { withExpense: true } satisfies ContractInput<'ReceiptDeleteQuery'>;
  return apiClient.delete(
    getDeleteEndpoint(statement),
    withExpense && statement.expenseOnDelete === 'ask' ? { params } : undefined,
  );
}

/** Which deletes went (a document already gone counts), and how many failed. */
export function tabulateDeleteResults(
  results: PromiseSettledResult<unknown>[],
  ids: string[],
): { succeeded: string[]; failed: number } {
  const succeeded: string[] = [];
  let failed = 0;
  results.forEach((result, index) => {
    const id = ids[index];
    if (!id) {
      return;
    }
    if (result.status === 'fulfilled') {
      succeeded.push(id);
      return;
    }
    const status = getApiErrorStatus(result.reason);
    if (status === 404 || status === 410) {
      succeeded.push(id);
      return;
    }
    failed += 1;
  });
  return { succeeded, failed };
}
