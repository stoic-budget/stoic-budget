'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { useIntlayer } from '@/app/i18n';
import apiClient from '@/app/lib/api';
import { getApiErrorCode, getApiErrorMessage } from '@/app/lib/api-error';
import { fetchGoalItems } from '@/app/lib/goals-api';
import { apiQueryDecoded, type ContractInput, checkContract } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';

/**
 * The goal one transaction counts toward, the goals it could count toward, the
 * linked goal's cost lines, and setters. `syncKey` changes when the transaction's amount, type or currency
 * was saved: a linked goal is then linked again, which recomputes the amount.
 */
export function useTransactionGoal(transactionId: string | null, syncKey?: string) {
  const t = useIntlayer('goalLinkField');
  const workspaceId = useWorkspaceId();
  const queryClient = useQueryClient();
  const linkKey = queryKeys.transactionGoal({ workspaceId, transactionId: transactionId ?? '' });

  const link = useQuery({
    queryKey: linkKey,
    queryFn: ({ signal }) =>
      apiQueryDecoded({
        url: `/transactions/${transactionId}/goal`,
        signal,
        contract: 'TransactionGoalLink',
      }),
    enabled: Boolean(workspaceId && transactionId),
  });
  const goals = useQuery({
    queryKey: queryKeys.goalsList(workspaceId),
    queryFn: ({ signal }) => apiQueryDecoded({ url: '/goals', signal, contract: 'GoalList' }),
    enabled: Boolean(workspaceId),
  });

  const linkedGoalId = link.data?.goal?.id ?? null;
  // A goal that refused the expense for holding too little: paying one of its
  // planned cost lines is still allowed, so its lines are offered.
  const [refused, setRefused] = useState<{ transactionId: string; goalId: string } | null>(null);
  const refusedGoalId = refused?.transactionId === transactionId ? refused.goalId : null;
  const itemsGoalId = refusedGoalId ?? linkedGoalId;
  const items = useQuery({
    queryKey: queryKeys.goalItems({ workspaceId, goalId: itemsGoalId ?? '' }),
    queryFn: ({ signal }) => fetchGoalItems(itemsGoalId ?? '', signal),
    enabled: Boolean(workspaceId && itemsGoalId),
  });
  const lines = items.data?.items ?? [];
  const planned = refusedGoalId ? lines.filter(item => item.status === 'planned') : lines;
  // With no planned line there is nothing to offer: the field stays as linked.
  const pendingGoalId = planned.length > 0 ? refusedGoalId : null;

  const mutation = useMutation({
    // `goalItemId` left out keeps the cost line already linked.
    mutationFn: async (body: ContractInput<'SetTransactionGoalBody'>) => {
      const url = `/transactions/${transactionId}/goal`;
      const response = await apiClient.put(url, body);
      return checkContract('TransactionGoalLink', response.data, url);
    },
    onSuccess: next => {
      setRefused(null);
      queryClient.setQueryData(linkKey, next);
    },
    onError: (error, body) => {
      const over = getApiErrorCode(error) === 'GOAL_WITHDRAWAL_OVER_SAVED';
      // Only a goal not yet linked: a refused change of line leaves the link as it was.
      if (over && transactionId && body.goalId && body.goalId !== linkedGoalId) {
        setRefused({ transactionId, goalId: body.goalId });
      }
      toast.error(getApiErrorMessage(error, t.saveFailed.value));
    },
    // Progress, pace and the goal page all read contributions.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['goals'] }),
  });

  // Both callers build `syncKey` as amount|type|currency.
  const income = syncKey?.split('|')[1] === 'income';

  const lastSync = useRef(syncKey);
  useEffect(() => {
    if (lastSync.current === syncKey) {
      return;
    }
    lastSync.current = syncKey;
    // Another amount may fit, so the refused goal can be picked again.
    setRefused(null);
    if (linkedGoalId) {
      mutation.mutate({ goalId: linkedGoalId });
    }
  }, [syncKey, linkedGoalId, mutation.mutate]);

  return {
    link: link.data ?? null,
    // A goal following an account fills from its balance and takes no rows,
    // but the purchase (never income) of one marked done; the one this row already counts
    // toward stays, so the field shows it.
    goals: (goals.data ?? []).filter(
      goal =>
        goal.id === linkedGoalId ||
        (goal.completedAt && !income) ||
        !goal.account ||
        goal.account.status === 'archived',
    ),
    items: planned,
    pendingGoalId,
    loading: link.isPending || goals.isPending,
    saving: mutation.isPending,
    setGoal: (goalId: string | null) => {
      setRefused(null);
      // Backing out of a refused goal leaves the link there is.
      if (pendingGoalId && (goalId === null || goalId === linkedGoalId)) return;
      mutation.mutate({ goalId });
    },
    setItem: (goalItemId: string | null) =>
      mutation.mutate({ goalId: pendingGoalId ?? linkedGoalId, goalItemId }),
  };
}
