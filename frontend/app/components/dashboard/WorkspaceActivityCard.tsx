'use client';

import { useQuery } from '@tanstack/react-query';
import type React from 'react';
import { useContext } from 'react';
import { CardLink, DashboardCard } from '@/app/components/dashboard/ui/DashboardCard';
import { useHouseholdMembers } from '@/app/components/transactions/hooks/useWorkspaceMembers';
import { WorkspaceDataContext } from '@/app/contexts/WorkspaceContext';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { useIntlayer, useLocale } from '@/app/i18n';
import { apiQueryDecoded, type ContractInput } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';
import { formatStoredDateTime } from '@/app/lib/user-format-store';
import { useOverviewMonth } from './overview-month';
import { useIsWideSection } from './section-span';

/**
 * Short: the point is "recently", and the full audit is a page of its own. A
 * half-width card shows the first five; with the row to itself, all it got.
 */
const ACTIVITY_LIMIT = 16;
const NARROW_ACTIVITY_LIMIT = 5;
const ACTIVITY_STALE_TIME = 60 * 1000;

/**
 * Who in the household moved what, lately, or in the Overview's month.
 *
 * Hidden for a workspace of one: with nobody else to have done it, every line
 * would read "you did this", which the rest of the dashboard already shows.
 */
export function WorkspaceActivityCard(): React.JSX.Element | null {
  const workspaceId = useWorkspaceId();
  const members = useHouseholdMembers();
  const t = useIntlayer('workspaceActivity');
  const { locale } = useLocale();
  const wide = useIsWideSection();
  const overview = useIntlayer('overviewTab');
  // The full log is the owner's and the admins' (AUDIT_VIEW); everyone else gets no link to it.
  // Read directly: outside a provider (isolated tests) the context is undefined.
  const role = useContext(WorkspaceDataContext)?.currentWorkspace?.memberRole;
  const opensLog = role === 'owner' || role === 'admin';
  // On the Overview, only its month's moves, named in the subtitle.
  const shown = useOverviewMonth();
  const month = shown?.month;

  const { data } = useQuery({
    queryKey: queryKeys.workspaceActivity({
      workspaceId,
      limit: ACTIVITY_LIMIT,
      month: month ?? null,
    }),
    queryFn: ({ signal }) =>
      apiQueryDecoded({
        url: '/audit-events/activity',
        params: { limit: ACTIVITY_LIMIT, month } satisfies ContractInput<'WorkspaceActivityQuery'>,
        signal,
        contract: 'WorkspaceActivity',
      }),
    staleTime: ACTIVITY_STALE_TIME,
    enabled: Boolean(workspaceId) && members.length > 0,
  });

  if (members.length === 0) {
    return null;
  }

  const all = data?.items ?? [];
  const items = wide ? all : all.slice(0, NARROW_ACTIVITY_LIMIT);

  return (
    <DashboardCard
      title={t.title.value}
      subtitle={shown?.label}
      action={opensLog ? <CardLink href="/audit">{overview.viewAll}</CardLink> : undefined}
    >
      {items.length === 0 ? (
        <p style={{ fontSize: 13, color: 'var(--muted-foreground)', margin: 0 }}>{t.empty.value}</p>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 10 }}>
          {items.map(item => (
            <li
              key={item.id}
              style={{ display: 'flex', alignItems: 'baseline', gap: 8, fontSize: 13 }}
            >
              <span style={{ fontWeight: 500, color: 'var(--foreground)' }}>{item.actorName}</span>
              <span style={{ flex: 1, minWidth: 0, color: 'var(--muted-foreground)' }}>
                {item.description ?? `${item.action} ${item.entityType}`}
              </span>
              <span
                style={{ fontSize: 11, color: 'var(--muted-foreground)', whiteSpace: 'nowrap' }}
              >
                {formatStoredDateTime(item.createdAt, locale)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </DashboardCard>
  );
}
