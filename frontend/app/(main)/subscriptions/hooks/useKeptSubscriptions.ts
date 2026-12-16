import { useQuery } from '@tanstack/react-query';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { apiQueryDecoded } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';
import { normalizeSubscription, type SubscriptionItem } from './useSubscriptionsPage';

/** Every subscription of the workspace, to pick one to merge with, once the picker opens. */
export function useKeptSubscriptions(open: boolean): {
  subscriptions: SubscriptionItem[];
  loading: boolean;
} {
  const workspaceId = useWorkspaceId();
  // The page's own list with no status filter: the two share one cache entry.
  const list = useQuery({
    queryKey: queryKeys.subscriptions({ workspaceId, status: 'all' }),
    queryFn: ({ signal }) =>
      apiQueryDecoded({ url: '/subscriptions', signal, contract: 'SubscriptionList' }).then(rows =>
        rows.map(normalizeSubscription),
      ),
    enabled: open && Boolean(workspaceId),
  });
  return { subscriptions: list.data ?? [], loading: list.isPending };
}
