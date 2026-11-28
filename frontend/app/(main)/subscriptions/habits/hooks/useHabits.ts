'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { useIntlayer } from '@/app/i18n';
import {
  createHabit,
  deleteHabit,
  fetchHabits,
  forgetHabitPayee,
  updateHabit,
} from '@/app/lib/habits-api';
import { queryKeys } from '@/app/lib/query-keys';

/** The viewer's habits for `month` (`YYYY-MM`), this month by default. */
export function useHabits(month: string | null = null) {
  const workspaceId = useWorkspaceId();
  return useQuery({
    queryKey: queryKeys.habits(workspaceId, month),
    queryFn: ({ signal }) => fetchHabits(month, signal),
    enabled: Boolean(workspaceId),
  });
}

/** Create, edit, delete a habit and forget a payee; each refreshes every tag list and figure. */
export function useHabitActions() {
  const t = useIntlayer('habitsPage');
  const workspaceId = useWorkspaceId();
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.tags(workspaceId) });
  const failed = (error: unknown) => {
    console.error('Habit change failed:', error);
    toast.error(t.toasts.failed.value);
  };

  const save = useMutation({
    mutationFn: (input: { id?: string; name: string; icon: string | null }) =>
      input.id
        ? updateHabit(input.id, { name: input.name, icon: input.icon })
        : createHabit({ name: input.name, icon: input.icon }),
    onSuccess: () => {
      toast.success(t.toasts.saved.value);
      return refresh();
    },
    onError: failed,
  });
  const remove = useMutation({
    mutationFn: deleteHabit,
    onSuccess: () => {
      toast.success(t.toasts.deleted.value);
      return refresh();
    },
    onError: failed,
  });
  const forget = useMutation({
    mutationFn: (input: { id: string; payeeId: string }) =>
      forgetHabitPayee(input.id, input.payeeId),
    onSuccess: () => {
      toast.success(t.toasts.forgotten.value);
      return refresh();
    },
    onError: failed,
  });
  return { save, remove, forget };
}
