'use client';

import { useQuery } from '@tanstack/react-query';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { apiQueryDecoded } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';

/** Whole months in a row that ended within the plan; 0 while unknown. */
export function usePlanStreak(): number {
  const workspaceId = useWorkspaceId();
  const query = useQuery({
    queryKey: queryKeys.planStreak(workspaceId),
    queryFn: ({ signal }) =>
      apiQueryDecoded({ url: '/budgets/plan-streak', signal, contract: 'PlanStreak' }),
    enabled: Boolean(workspaceId),
  });
  return query.data?.months ?? 0;
}
