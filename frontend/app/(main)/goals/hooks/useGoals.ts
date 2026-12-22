'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef } from 'react';
import toast from 'react-hot-toast';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import apiClient from '@/app/lib/api';
import { getApiErrorMessage } from '@/app/lib/api-error';
import type { GoalAccount, GoalCover, GoalPurchase } from '@/app/lib/contracts';
import { apiQueryDecoded, type ContractInput, checkContract } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';

/** How the goal's picture should be drawn. */
export type { GoalCover } from '@/app/lib/contracts';

/**
 * What the picker hands back, which is not the same shape the server returns:
 * a photo is chosen by its Openverse id, and only afterwards becomes a stored
 * file the goal serves by its own id.
 */
export type GoalCoverSelection =
  | { kind: 'preset'; preset: string }
  | { kind: 'photo'; photoId: string; attribution: string };

export interface Goal {
  id: string;
  name: string;
  targetAmount: number;
  currency: string;
  targetDate: string | null;
  currentAmount: number | null;
  remaining: number | null;
  percent: number | null;
  isReached: boolean;
  cover: GoalCover | null;
  /** The account whose balance is the goal's progress, if it follows one. */
  account: GoalAccount | null;
  /** When someone marked it done; null while it is open. */
  completedAt: string | null;
  /** The linked expenses of a goal marked done. */
  purchase?: GoalPurchase | null;
}

export interface GoalFormData {
  name: string;
  targetAmount: number;
  targetDate: string;
  /**
   * `undefined` means "leave the cover alone", `null` means "remove it". The
   * distinction matters on edit, where not opening the picker must not wipe
   * the picture the goal already has.
   */
  cover?: GoalCoverSelection | null;
  /** The account to follow; null counts contributions. Always sent, as shown. */
  walletId: string | null;
}

export const EMPTY_GOAL_FORM: GoalFormData = {
  name: '',
  targetAmount: 0,
  targetDate: '',
  walletId: null,
};

interface UseGoalsState {
  goals: Goal[];
  isPending: boolean;
  isFetching: boolean;
  error: string | null;
  saving: boolean;
  reload: () => void;
  createGoal: (form: GoalFormData) => Promise<boolean>;
  updateGoal: (id: string, form: GoalFormData) => Promise<boolean>;
  deleteGoal: (id: string) => Promise<void>;
  /** True marks the goal done, false reopens it. */
  setCompleted: (id: string, completed: boolean) => Promise<boolean>;
  /** `idempotencyKey`: one per opened form, so a second Save answers the first contribution. */
  addContribution: (
    id: string,
    amount: number,
    note: string,
    idempotencyKey: string,
  ) => Promise<boolean>;
}

/**
 * The cover is its own request because it is its own resource: picking a photo
 * downloads bytes, which has no business happening inside the write that renames
 * a goal. On create the goal has to exist first, so the id only becomes
 * available after the POST.
 */
async function applyCover(
  goalId: string,
  cover: GoalCoverSelection | null | undefined,
): Promise<void> {
  if (cover === undefined) {
    return;
  }
  if (cover === null) {
    await apiClient.delete(`/goals/${goalId}/cover`);
    return;
  }
  await apiClient.put(
    `/goals/${goalId}/cover`,
    cover.kind === 'preset'
      ? { preset: cover.preset }
      : ({ photoId: cover.photoId } satisfies ContractInput<'SetGoalCoverBody'>),
  );
}

/** What the toasts say when a write fails; the server's own message wins when it has one. */
export interface GoalFailureTexts {
  saveFailed: string;
  coverFailed: string;
}

export function useGoals(texts?: GoalFailureTexts): UseGoalsState {
  // Workspace-scoped: the request itself does not mention the workspace (the
  // server scopes by session), so the key carries it explicitly.
  const workspaceId = useWorkspaceId();
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: queryKeys.goalsList(workspaceId),
    queryFn: ({ signal }) => apiQueryDecoded({ url: '/goals', signal, contract: 'GoalList' }),
    enabled: Boolean(workspaceId),
  });

  const mutation = useMutation({
    mutationFn: (request: () => Promise<unknown>) => request(),
    // The whole prefix, as the goal page does: its detail, plan and flow show the same goal.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['goals'] }),
  });

  // `saving` reaches the Save button only after a render, so a double click
  // sends twice; the ref answers the second click at once (#1360).
  const inFlight = useRef(false);
  const submit = useCallback(
    // `guard: false` for a delete: it must not be dropped because a save is on its way.
    async (request: () => Promise<unknown>, guard = true) => {
      if (guard && inFlight.current) return false;
      if (guard) inFlight.current = true;
      return await mutation
        .mutateAsync(request)
        .then(() => true)
        .catch(error => {
          toast.error(getApiErrorMessage(error, texts?.saveFailed));
          return false;
        })
        .finally(() => {
          if (guard) inFlight.current = false;
        });
    },
    [mutation.mutateAsync, texts?.saveFailed],
  );

  // The goal is saved even when its picture is not: say so, without calling the save a failure.
  const coverOf = useCallback(
    (goalId: string, cover: GoalFormData['cover']) =>
      applyCover(goalId, cover).catch(error => {
        toast.error(getApiErrorMessage(error, texts?.coverFailed));
      }),
    [texts?.coverFailed],
  );

  const toPayload = (form: GoalFormData) => ({
    name: form.name.trim(),
    targetAmount: form.targetAmount,
    // An empty date field means "no deadline": null removes one, a missing field would keep it.
    targetDate: form.targetDate === '' ? null : form.targetDate,
    walletId: form.walletId,
  });

  const createGoal = useCallback(
    (form: GoalFormData) =>
      submit(async () => {
        const response = await apiClient.post(
          '/goals',
          toPayload(form) satisfies ContractInput<'CreateGoalBody'>,
        );
        const goal = await checkContract('GoalWithProgress', response.data, '/goals');
        await coverOf(goal.id, form.cover);
      }),
    [submit, coverOf],
  );

  const updateGoal = useCallback(
    (id: string, form: GoalFormData) =>
      submit(async () => {
        await apiClient.put(
          `/goals/${id}`,
          toPayload(form) satisfies ContractInput<'UpdateGoalBody'>,
        );
        await coverOf(id, form.cover);
      }),
    [submit, coverOf],
  );

  const deleteGoal = useCallback(
    async (id: string) => {
      await submit(() => apiClient.delete(`/goals/${id}`), false);
    },
    [submit],
  );

  const setCompleted = useCallback(
    (id: string, completed: boolean) =>
      submit(() =>
        apiClient.put(`/goals/${id}`, { completed } satisfies ContractInput<'UpdateGoalBody'>),
      ),
    [submit],
  );

  const addContribution = useCallback(
    (id: string, amount: number, note: string, idempotencyKey: string) =>
      submit(() =>
        apiClient.post(
          `/goals/${id}/contributions`,
          {
            amount,
            note: note.trim() === '' ? undefined : note.trim(),
          } satisfies ContractInput<'CreateContributionBody'>,
          // The amount is part of it: a retry after editing the amount is a new contribution.
          { headers: { 'idempotency-key': `${idempotencyKey}:${amount}` } },
        ),
      ),
    [submit],
  );

  const reload = useCallback((): void => {
    void query.refetch();
  }, [query.refetch]);

  return {
    goals: query.data ?? [],
    isPending: query.isPending,
    isFetching: query.isFetching,
    // A failed write has its own toast; this is the list that could not load.
    error: query.isError ? 'failed' : null,
    saving: mutation.isPending,
    reload,
    createGoal,
    updateGoal,
    deleteGoal,
    setCompleted,
    addContribution,
  };
}
