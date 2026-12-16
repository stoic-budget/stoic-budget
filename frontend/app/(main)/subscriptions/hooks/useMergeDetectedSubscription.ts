import { useMutation } from '@tanstack/react-query';
import { useMemo } from 'react';
import toast from 'react-hot-toast';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { useIntlayer } from '@/app/i18n';
import apiClient from '@/app/lib/api';
import { getApiErrorMessage } from '@/app/lib/api-error';
import { type ContractInput, checkContract } from '@/app/lib/query-fn-schema';
import { useKeptSubscriptions } from './useKeptSubscriptions';
import type { SubscriptionItem } from './useSubscriptionsPage';
import { useSubscriptionsRefresh } from './useSubscriptionsRefresh';

/**
 * Merges a detected subscription into one already kept. The server moves the
 * payments and removes the detected one in one go, so it happens or it does not.
 */
export function useMergeDetectedSubscription(
  source: SubscriptionItem,
  open: boolean,
): {
  subscriptions: SubscriptionItem[];
  loading: boolean;
  merging: boolean;
  /** `onMerged` runs before the lists refetch: the card of a removed subscription must not ask for it again. */
  merge: (target: SubscriptionItem, onMerged: () => void) => void;
} {
  const text = useIntlayer('mergeIntoSubscription');
  const refresh = useSubscriptionsRefresh(useWorkspaceId());
  const { subscriptions, loading } = useKeptSubscriptions(open);
  const others = useMemo(
    () => subscriptions.filter(sub => sub.id !== source.id),
    [subscriptions, source.id],
  );

  const { mutate, isPending } = useMutation({
    mutationFn: async ({ target }: { target: SubscriptionItem; onMerged: () => void }) => {
      const url = `/subscriptions/${source.id}/merge`;
      const body = { targetId: target.id } satisfies ContractInput<'MergeSubscriptionBody'>;
      const response = await apiClient.post(url, body);
      return checkContract('SubscriptionMergeResult', response.data, url);
    },
    onSuccess: ({ leftOut }, { target, onMerged }) => {
      const merged = text.merged.value.replace('{{vendor}}', target.vendorName);
      toast.success(
        leftOut > 0
          ? `${merged} ${text.leftOut.value.replace('{{count}}', String(leftOut))}`
          : merged,
      );
      onMerged();
    },
    onError: error => toast.error(getApiErrorMessage(error, text.mergeFailed.value)),
    onSettled: refresh,
  });

  return {
    subscriptions: others,
    loading,
    merging: isPending,
    merge: (target, onMerged) => mutate({ target, onMerged }),
  };
}
