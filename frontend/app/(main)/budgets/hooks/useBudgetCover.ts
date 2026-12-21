'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { useIntlayer } from '@/app/i18n';
import apiClient from '@/app/lib/api';
import { getApiErrorMessage } from '@/app/lib/api-error';
import { invalidateFinancialData } from '@/app/lib/invalidate-document-lists';
import type { ContractInput } from '@/app/lib/query-fn-schema';

/** Covers an overspent budget from another one for the period we are in, and takes it back. */
export function useBudgetCover() {
  const t = useIntlayer('budgetCover');
  const queryClient = useQueryClient();
  const refresh = () => {
    invalidateFinancialData();
    // The prefix of every budget list: this month's and any other month's.
    return queryClient.invalidateQueries({ queryKey: ['budgets'] });
  };
  const onError = (error: unknown) => toast.error(getApiErrorMessage(error, t.failed.value));

  const cover = useMutation({
    mutationFn: async ({ id, ...body }: { id: string } & ContractInput<'CoverBudgetBody'>) => {
      await apiClient.post(`/budgets/${id}/cover`, body satisfies ContractInput<'CoverBudgetBody'>);
    },
    onSuccess: refresh,
    onError,
  });
  const undo = useMutation({
    mutationFn: async ({ id, moveId }: { id: string; moveId: string }) => {
      await apiClient.delete(`/budgets/${id}/cover/${moveId}`);
    },
    onSuccess: refresh,
    onError,
  });
  return { cover, undo, busy: cover.isPending || undo.isPending };
}
