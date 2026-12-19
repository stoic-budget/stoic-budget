'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { useIntlayer } from '@/app/i18n';
import apiClient from '@/app/lib/api';
import { invalidateFinancialData } from '@/app/lib/invalidate-document-lists';
import { apiQueryDecoded, type ContractInput, checkContract } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';

const BULK_URL = '/transactions/bulk-update';

/**
 * Counts crypto rows as income or spending, or stops counting them. The server
 * skips a row it may not count (a swap or other transfer leg, a row without a
 * price) and answers only the rows it changed, so the toast can say how many
 * were skipped. Every figure built from transactions is refreshed, as for a
 * category change.
 */
export function useSetCountsAsFlow(): {
  setCounted: (txIds: string[], counted: boolean) => Promise<boolean>;
  saving: boolean;
} {
  const t = useIntlayer('cryptoFlow');
  const mutation = useMutation({
    mutationFn: async ({ txIds, counted }: { txIds: string[]; counted: boolean }) => {
      const response = await apiClient.post(BULK_URL, {
        items: txIds.map(id => ({ id, updates: { countsAsFlow: counted } })),
      } satisfies ContractInput<'BulkUpdateRequestBody'>);
      return (await checkContract('TransactionRecordList', response.data, BULK_URL)).length;
    },
    onSuccess: () => {
      invalidateFinancialData();
    },
  });
  const setCounted = (txIds: string[], counted: boolean) =>
    mutation.mutateAsync({ txIds, counted }).then(
      changed => {
        const count = (template: string, value: number) =>
          template.replace('{count}', String(value));
        toast.success(count(counted ? t.counted.value : t.uncounted.value, changed));
        if (txIds.length > changed) {
          toast(count(t.skipped.value, txIds.length - changed));
        }
        return true;
      },
      (error: unknown) => {
        console.error('Failed to change whether crypto rows count as income or spending:', error);
        toast.error(t.failed.value);
        return false;
      },
    );
  return { setCounted, saving: mutation.isPending };
}

/**
 * Whether a crypto row pays a bill or a receivable: it then counts whatever the
 * tick says. Read from the row's own record (the Crypto page's drawer has it
 * cached already); nothing is asked for any other row.
 */
export function useSettlesBill(transactionId: string): boolean {
  const workspaceId = useWorkspaceId();
  const record = useQuery({
    queryKey: queryKeys.transactionRecord({ workspaceId, transactionId }),
    queryFn: ({ signal }) =>
      apiQueryDecoded({
        url: `/transactions/${transactionId}`,
        signal,
        contract: 'TransactionRecord',
      }),
    enabled: Boolean(workspaceId),
  });
  return record.data?.settlesBill === true;
}
