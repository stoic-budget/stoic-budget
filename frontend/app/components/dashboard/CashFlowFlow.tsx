'use client';

import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import type React from 'react';
import { useMemo, useState } from 'react';
import { SetRateLink } from '@/app/(main)/dashboard/components/MissingRatesBanner';
import {
  buildCashFlowSankey,
  cashFlowChartHeight,
  OTHER_CATEGORY_ID,
  sankeyCategoryEvents,
} from '@/app/(main)/reports/components/cash-flow/cash-flow.chart';
import { SpendFlowSkeleton } from '@/app/(main)/statements/components/analytics/flow/SpendFlowSkeleton';
import { resolveDocumentsHref } from '@/app/(main)/statements/components/documents-for-rows';
import { BarChart3 } from '@/app/components/icons';
import { LazyECharts } from '@/app/components/ui/lazy-echarts';
import { useIsMobile } from '@/app/hooks/useIsMobile';
import { usePayPeriods } from '@/app/hooks/usePayPeriods';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { useIntlayer } from '@/app/i18n';
import { usePrivacyMode } from '@/app/lib/privacy-mode';
import { apiQueryDecoded, type ContractInput } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';
import { useCategoryName } from '@/app/lib/use-category-name';
import { foldSmallest, monthRange, withoutSubcategories } from './cash-flow-flow';
import { useOverviewHrefMarker } from './overview-month';
import { CardEmpty } from './ui';

/** The lines drawing in again after a month switch: the first draw's animation, shortened. */
const SWITCH_ANIMATION = { animationDuration: 400, animationEasing: 'cubicOut' } as const;

interface CashFlowFlowProps {
  /** The dashboard's picked month (YYYY-MM). */
  month: string;
  formatAmount: (value: number) => string;
}

/**
 * The card's month as the Reports sankey, one level shallower: where the
 * income came from and which categories it went to, the smallest of each
 * folded into "Other". Same endpoint and the same default switches as the
 * card's own figures (no transfers, refunds as income); filters,
 * subcategories and comparisons stay in Reports. A category opens its
 * documents as it does there; "Other" opens Reports, which shows what it folds.
 */
export function CashFlowFlow({ month, formatAmount }: CashFlowFlowProps): React.JSX.Element {
  const t = useIntlayer('cashFlowCard');
  const otherName = t.flowOther.value;
  const workspaceId = useWorkspaceId();
  const { resolvedTheme } = useTheme();
  const isMobile = useIsMobile();
  const privacy = usePrivacyMode();
  const categoryName = useCategoryName();
  const { from, to } = monthRange(month, usePayPeriods().context);
  const params = { dateFrom: from, dateTo: to } satisfies ContractInput<'CashFlowMapQuery'>;
  const query = useQuery({
    // The Reports key: a month opened there and here is fetched once.
    queryKey: queryKeys.cashFlowMap({ workspaceId, params: JSON.stringify(params) }),
    queryFn: ({ signal }) =>
      apiQueryDecoded({ url: '/reports/cash-flow-map', params, signal, contract: 'CashFlowMap' }),
    // Switching months keeps the last month's flow on screen until the next one is in,
    // never another workspace's.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === workspaceId ? previous : undefined,
    enabled: Boolean(workspaceId),
  });
  // The first flow drawn opens with the full animation; each month's data that replaces it is
  // drawn on a fresh chart in a short take. ECharts plays a sankey's line reveal only on a
  // chart's first draw, so the chart is remounted (keyed by `redraws`) rather than updated.
  // Keyed to the data, not the month: the placeholder kept on screen while the next month
  // loads is the same object, so it is not drawn twice.
  const [drawnData, setDrawnData] = useState(query.data);
  const [redraws, setRedraws] = useState(0);
  if (query.data && query.data !== drawnData) {
    if (drawnData) setRedraws(redraws + 1);
    setDrawnData(query.data);
  }
  const switched = redraws > 0;
  const sankey = useMemo(
    () => (query.data ? foldSmallest(withoutSubcategories(query.data.sankey), otherName) : null),
    [query.data, otherName],
  );
  const option = useMemo(
    () =>
      sankey
        ? {
            ...buildCashFlowSankey(
              { sankey },
              resolvedTheme,
              formatAmount,
              isMobile,
              categoryName,
              privacy,
            ),
            ...(switched ? SWITCH_ANIMATION : {}),
          }
        : null,
    // formatAmount is rebuilt every render; the chart only needs to follow the data and theme.
    // biome-ignore lint/correctness/useExhaustiveDependencies: see above
    [sankey, resolvedTheme, isMobile, categoryName, privacy, switched],
  );

  const router = useRouter();
  // "Other" leads to a month's page, marked as "View all" is when that month is past.
  const markHref = useOverviewHrefMarker();
  // The period of the flow on screen, not the picked month: while the next
  // month loads, the last one is still the one being clicked.
  const period = query.data?.period;
  const events = useMemo(
    () =>
      sankeyCategoryEvents(categoryId => {
        if (!period) return;
        if (`cat:${categoryId}` === OTHER_CATEGORY_ID) {
          router.push(markHref(`/reports?tab=cash-flow&from=${period.from}&to=${period.to}`));
          return;
        }
        void resolveDocumentsHref({ categoryId }, period.from, period.to).then(href =>
          router.push(href),
        );
      }),
    [period, router, markHref],
  );

  if (query.isPending) {
    return <SpendFlowSkeleton />;
  }
  // No rate, no flow: bands drawn without the unrated rows would read as the whole.
  if (query.data?.missingRates.length) {
    return (
      <p className="seneca-dashboard__card-note" style={{ color: 'var(--attention)' }}>
        {t.missingRates.value.replace('{{currencies}}', query.data.missingRates.join(', '))}{' '}
        <SetRateLink gaps={query.data.missing} />
      </p>
    );
  }
  if (!(sankey && option) || sankey.links.length === 0) {
    return (
      <CardEmpty icon={BarChart3} fill>
        {t.empty}
      </CardEmpty>
    );
  }
  return (
    <LazyECharts
      key={redraws}
      option={option}
      onEvents={events}
      style={{ height: cashFlowChartHeight({ sankey }), width: '100%' }}
      notMerge
    />
  );
}
