'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import type { SetOwedBody } from '@/app/lib/contracts';
import {
  clearOwed,
  fetchOwedForRow,
  fetchOwedList,
  setOwed,
  writeOffOwed,
} from '@/app/lib/owed-to-me-api';
import { queryKeys } from '@/app/lib/query-keys';

/** Who still owes what, per person: the page behind Payees. */
export function useOwedList() {
  const workspaceId = useWorkspaceId();
  return useQuery({
    queryKey: queryKeys.owedToMe(workspaceId),
    queryFn: ({ signal }) => fetchOwedList(signal),
    enabled: Boolean(workspaceId),
  });
}

/** One expense's debt, and what can be done to it. */
export function useRowOwed(transactionId: string, failedText: string, enabled: boolean) {
  const workspaceId = useWorkspaceId();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: [...queryKeys.owedToMe(workspaceId), 'row', transactionId] as const,
    queryFn: ({ signal }) => fetchOwedForRow(transactionId, signal),
    enabled: enabled && Boolean(workspaceId),
  });
  const settled = {
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.owedToMe(workspaceId) }),
    onError: () => {
      toast.error(failedText);
    },
  };
  const save = useMutation({
    mutationFn: (body: SetOwedBody) => setOwed(transactionId, body),
    ...settled,
  });
  const remove = useMutation({ mutationFn: () => clearOwed(transactionId), ...settled });
  const writeOff = useMutation({ mutationFn: () => writeOffOwed(transactionId), ...settled });
  return { owed: query.data?.owed ?? null, save, remove, writeOff };
}
