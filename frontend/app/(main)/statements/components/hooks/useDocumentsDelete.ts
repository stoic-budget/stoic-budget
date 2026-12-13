import { useState } from 'react';
import toast from 'react-hot-toast';
import { useIntlayer } from '@/app/i18n';
import { invalidateFinancialData } from '@/app/lib/invalidate-document-lists';
import { copiesElsewhere } from '@/app/lib/statement-copies-api';
import { isScanReceiptStatement, type StatementLike } from '../StatementsListView.utils';
import {
  type DeleteDocumentsPlan,
  deleteDocument,
  planDocumentsDelete,
  tabulateDeleteResults,
} from './document-delete';

interface UseDocumentsDeleteParams {
  displayStatements: StatementLike[];
  selectedStatementIds: string[];
  setSelectedStatementIds: React.Dispatch<React.SetStateAction<string[]>>;
  setSelectedActionsOpen: (open: boolean) => void;
  search: string;
  onRefreshStatements: (opts?: { search?: string; showErrorToast?: boolean }) => Promise<void>;
  onRefreshReceipts: (opts?: { silent?: boolean; showErrorToast?: boolean }) => Promise<void>;
}

/**
 * Deleting the selected documents: the selection opens the delete dialog,
 * which says how many expenses go with their receipts; the dialog's answer
 * runs the deletes. Cancel deletes nothing.
 */
export function useDocumentsDelete({
  displayStatements,
  selectedStatementIds,
  setSelectedStatementIds,
  setSelectedActionsOpen,
  search,
  onRefreshStatements,
  onRefreshReceipts,
}: UseDocumentsDeleteParams) {
  const selectionText = useIntlayer('statementsSelection');
  const [deletePlan, setDeletePlan] = useState<DeleteDocumentsPlan | null>(null);
  const [deleteRunning, setDeleteRunning] = useState(false);

  const handleDeleteSelected = async () => {
    const items = displayStatements.filter(statement =>
      selectedStatementIds.includes(statement.id),
    );
    if (items.length > 0) {
      setSelectedActionsOpen(false);
      // A scan's id is its receipt's: only statements have rows others copy.
      const statementIds = items.filter(item => !isScanReceiptStatement(item)).map(item => item.id);
      const copies = statementIds.length > 0 ? await copiesElsewhere(statementIds) : 0;
      setDeletePlan({ ...planDocumentsDelete(items), copies });
    }
  };

  const cancelDeleteSelected = () => {
    if (!deleteRunning) {
      setDeletePlan(null);
    }
  };

  const runDelete = async (items: StatementLike[], withExpense: boolean) => {
    const results = await Promise.allSettled(
      items.map(statement => deleteDocument(statement, withExpense)),
    );
    const { succeeded: deletedIds, failed } = tabulateDeleteResults(
      results,
      items.map(statement => statement.id),
    );
    if (deletedIds.length === 0) {
      toast.error(selectionText.deleteFailed.value);
      return;
    }
    setSelectedStatementIds(prev => prev.filter(id => !deletedIds.includes(id)));
    // Their money leaves balances, budgets and the dashboard now, not in 30 s (#1380).
    invalidateFinancialData();
    // Scanned and emailed documents come from the receipts list, not /statements.
    await Promise.all([
      onRefreshStatements({ search, showErrorToast: false }),
      onRefreshReceipts({ silent: true, showErrorToast: false }),
    ]);
    toast.success(
      failed > 0
        ? selectionText.deletedPartial.value
            .replace('{count}', String(deletedIds.length))
            .replace('{failed}', String(failed))
        : selectionText.deleted.value,
    );
  };

  /** The dialog's answer: `withExpense` also takes older receipts' expenses. */
  const confirmDeleteSelected = async (withExpense: boolean) => {
    if (!deletePlan || deleteRunning) {
      return;
    }
    setDeleteRunning(true);
    try {
      await runDelete(deletePlan.items, withExpense);
    } catch (error) {
      console.error('Failed to delete selected statements:', error);
      toast.error(selectionText.deleteFailed.value);
    } finally {
      setDeleteRunning(false);
      setDeletePlan(null);
    }
  };

  return {
    handleDeleteSelected,
    deletePlan,
    deleteRunning,
    confirmDeleteSelected,
    cancelDeleteSelected,
  };
}
