'use client';

import { useState } from 'react';
import toast from 'react-hot-toast';
import { useSaveRule } from '@/app/components/rules/useRules';
import { useWorkspacePermission } from '@/app/hooks/useWorkspacePermission';
import { getApiErrorMessage } from '@/app/lib/api-error';
import { type AlwaysFileTarget, alwaysFileTarget, otherOpenRows } from '../lib/always-file';
import type { ReviewInboxItem, ReviewTransactionItem } from '../lib/review-inbox-model';

interface Filed {
  counterparty: string;
  categoryId: string;
  categoryName: string;
  /** The rows just approved: they may still be on screen until the queue reloads. */
  approved: ReadonlySet<string>;
}

interface Input {
  /** The rows the bar would approve. */
  rows: ReviewTransactionItem[];
  items: ReviewInboxItem[];
  categoryId: string;
  categoryName: string;
  failedText: string;
  approve: (categoryId?: string, ids?: string[]) => Promise<void>;
}

const directionCondition = (value: 'income' | 'expense') => ({
  field: 'direction' as const,
  operator: 'equals' as const,
  value,
});

/**
 * The bulk bar's "always file this payee under this category": the checkbox
 * (offered for one payee and one category), the rule it saves on approving, and
 * the offer to file the payee's other open rows the same way.
 */
export function useAlwaysFile({
  rows,
  items,
  categoryId,
  categoryName,
  failedText,
  approve,
}: Input) {
  const canEditRules = useWorkspacePermission('category.edit');
  const save = useSaveRule();
  const [checked, setChecked] = useState(false);
  const [filed, setFiled] = useState<Filed | null>(null);
  const target: AlwaysFileTarget | null =
    canEditRules && categoryId ? alwaysFileTarget(rows) : null;

  /** Saves the rule when ticked, then approves; a rule that fails stops the approval. */
  const approveWithRule = async () => {
    const approvedIds = rows.map(row => row.id);
    if (checked && target) {
      try {
        await save.mutateAsync({
          id: null,
          body: {
            name: `${target.counterparty} → ${categoryName}`,
            matchMode: 'all',
            conditions: [
              { field: 'counterparty_name', operator: 'contains', value: target.counterparty },
              ...(target.direction ? [directionCondition(target.direction)] : []),
            ],
            result: { categoryId },
          },
        });
      } catch (error) {
        toast.error(getApiErrorMessage(error, failedText));
        return;
      }
      setFiled({
        counterparty: target.counterparty,
        categoryId,
        categoryName,
        approved: new Set(approvedIds),
      });
      setChecked(false);
    }
    await approve(categoryId, approvedIds);
  };

  const others = filed ? otherOpenRows(items, filed.counterparty, filed.approved) : [];
  const fileOthers = async () => {
    if (!filed) return;
    await approve(filed.categoryId, others);
    setFiled(null);
  };

  return {
    target,
    checked: checked && target !== null,
    setChecked,
    approveWithRule,
    offer: filed && others.length > 0 ? { ...filed, count: others.length } : null,
    fileOthers,
    saving: save.isPending,
  };
}
