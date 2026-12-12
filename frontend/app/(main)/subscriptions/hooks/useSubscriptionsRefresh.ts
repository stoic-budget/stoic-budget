import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { invalidateFinancialData } from '@/app/lib/invalidate-document-lists';

/** After a subscription changed: its own page, and Forecast and the budgets' reserve. */
export function useSubscriptionsRefresh(workspaceId: string | null): () => Promise<void> {
  const queryClient = useQueryClient();
  return useCallback(() => {
    invalidateFinancialData();
    return queryClient.invalidateQueries({ queryKey: ['subscriptions', workspaceId] });
  }, [queryClient, workspaceId]);
}
