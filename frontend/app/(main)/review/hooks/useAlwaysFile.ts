'use client';

import { useState } from 'react';
import toast from 'react-hot-toast';
import { useSaveRule } from '@/app/components/rules/useRules';
import { useWorkspacePermission } from '@/app/hooks/useWorkspacePermission';
import { getApiErrorMessage } from '@/app/lib/api-error';
import { type AlwaysFileTarget, alwaysFileTarget } from '../lib/always-file';
import type { ReviewTransactionItem } from '../lib/review-inbox-model';

interface Input {
  /** The rows the bar would approve. */
  rows: ReviewTransactionItem[];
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
 * (offered for one payee and one category) and the rule it saves on approving. The
 * payee's other open rows are offered by the page's own "file them too" prompt.
 */
export function useAlwaysFile({ rows, categoryId, categoryName, failedText, approve }: Input) {
  const canEditRules = useWorkspacePermission('category.edit');
  const save = useSaveRule();
  // The payee and category the box was ticked for: a tick never carries over to another.
  const [tickedFor, setTickedFor] = useState<string | null>(null);
  const target: AlwaysFileTarget | null =
    canEditRules && categoryId ? alwaysFileTarget(rows) : null;
  const key = target ? `${target.counterparty.toLowerCase()}|${categoryId}` : null;
  const checked = key !== null && tickedFor === key;
  const setChecked = (value: boolean) => setTickedFor(value ? key : null);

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
      setTickedFor(null);
    }
    await approve(categoryId, approvedIds);
  };

  return {
    target,
    checked,
    setChecked,
    approveWithRule,
    saving: save.isPending,
  };
}
