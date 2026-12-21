'use client';

import { useMutation } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { useIntlayer } from '@/app/i18n';
import api from '@/app/lib/api';
import { invalidateFinancialData } from '@/app/lib/invalidate-document-lists';
import type { ContractInput } from '@/app/lib/query-fn-schema';

/**
 * Marks an expense as money moved to an own account the app does not track
 * (neither spending nor income), or counts it as spending again. The row stays
 * in its account's balance, so every figure built from transactions refreshes.
 */
export function useOwnAccountMove(transactionId: string) {
  const t = useIntlayer('ownAccountMove');
  const mutation = useMutation({
    mutationFn: async (updates: { movedToOwnAccount: boolean; ownAccountName?: string | null }) => {
      // One row on its own: a refusal (an income row, a transfer leg) must reach the toast.
      await api.put(
        `/transactions/${transactionId}`,
        updates satisfies ContractInput<'UpdateTransactionBody'>,
      );
    },
    onSuccess: () => {
      invalidateFinancialData();
    },
    onError: () => {
      toast.error(t.failed.value);
    },
  });
  return {
    saving: mutation.isPending,
    move: (name: string, done: () => void) =>
      mutation.mutate(
        { movedToOwnAccount: true, ownAccountName: name.trim() || null },
        { onSuccess: done },
      ),
    undo: () => mutation.mutate({ movedToOwnAccount: false }),
  };
}
