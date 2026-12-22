'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { useIntlayer } from '@/app/i18n';
import apiClient from '@/app/lib/api';
import { getApiErrorMessage } from '@/app/lib/api-error';
import { DUPLICATE_EXPENSE_HREF, stashManualPrefill } from '@/app/lib/manual-expense-prefill';
import { apiQueryDecoded, type ContractInput } from '@/app/lib/query-fn-schema';
import type { Goal } from './useGoals';

/**
 * "Which purchase finished this goal?": the likely expenses, linking one of
 * them, or booking it through the manual expense form. The goal is done already
 * and none of this can undo that.
 */
export function useFinishingPurchase(goal: Goal, onDone: () => void) {
  const t = useIntlayer('goalLinkField');
  const router = useRouter();
  const workspaceId = useWorkspaceId();
  const queryClient = useQueryClient();

  const candidates = useQuery({
    queryKey: ['goals', 'purchase-candidates', workspaceId, goal.id],
    queryFn: ({ signal }) =>
      apiQueryDecoded({
        url: `/goals/${goal.id}/purchase-candidates`,
        signal,
        contract: 'GoalPurchaseCandidates',
      }),
    enabled: Boolean(workspaceId),
  });

  const link = useMutation({
    mutationFn: (transactionId: string) =>
      apiClient.put(`/transactions/${transactionId}/goal`, {
        goalId: goal.id,
      } satisfies ContractInput<'SetTransactionGoalBody'>),
    onSuccess: onDone,
    onError: error => toast.error(getApiErrorMessage(error, t.saveFailed.value)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['goals'] }),
  });

  const addExpense = () => {
    // The person says where they bought it; the goal's name describes what.
    stashManualPrefill({
      amount: String(goal.targetAmount),
      currency: goal.currency,
      description: goal.name,
      merchant: '',
      categoryId: '',
      taxRateId: '',
      goalId: goal.id,
    });
    onDone();
    router.push(DUPLICATE_EXPENSE_HREF);
  };

  return {
    candidates: candidates.data ?? [],
    loading: candidates.isPending,
    saving: link.isPending,
    pick: (transactionId: string) => link.mutate(transactionId),
    addExpense,
  };
}
