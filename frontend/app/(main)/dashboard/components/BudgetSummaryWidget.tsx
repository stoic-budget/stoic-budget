'use client';

import LinearProgress from '@mui/material/LinearProgress';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import type React from 'react';
import { useIsWideSection } from '@/app/components/dashboard/section-span';
import { CardEmpty, CardLink, DashboardCard } from '@/app/components/dashboard/ui';
import { BudgetRowsSkeleton } from '@/app/components/dashboard/ui/card-skeletons';
import { usePresentPeriod } from '@/app/components/dashboard/use-period-label';
import { Wallet } from '@/app/components/icons';
import { fillTemplateNodes } from '@/app/components/ui/private-amount';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { useIntlayer, useLocale } from '@/app/i18n';
import { formatMoney } from '@/app/lib/format-money';
import { queryKeys } from '@/app/lib/query-keys';
import { useCategoryName } from '@/app/lib/use-category-name';
import { type BudgetItem as BudgetSummary, fetchBudgets } from '../../budgets/hooks/useBudgetsPage';
import { MissingRatesBanner } from './MissingRatesBanner';

/** A half-width card shows the most used few; with the row to itself, every budget. */
const VISIBLE_BUDGETS = 5;
/** Rows drawn while the budgets load. */
const LOADING_BUDGETS = 3;

/**
 * Colour only for what needs acting on: a budget in its last tenth turns
 * ochre, one past its limit terracotta, the rest stay a calm sage. At 80% the
 * warning caught half the list, so it starts at 90.
 */
export function budgetTone(percent: number): 'calm' | 'near' | 'over' {
  if (percent > 100) {
    return 'over';
  }
  if (percent >= 90) {
    return 'near';
  }
  return 'calm';
}

const TONE_FILL: Record<ReturnType<typeof budgetTone>, string> = {
  calm: 'var(--primary)',
  near: 'var(--attention)',
  over: 'var(--money-down)',
};

/**
 * The budgets page measured on the card's month; the current one (`present`,
 * by the workspace's month rule) needs no month.
 */
function budgetsHref(month: string, present: string, toList: boolean): string {
  const query = month !== present ? `?month=${month}` : '';
  return `/budgets${query}${toList ? '#budget-list' : ''}`;
}

function mostUsed(budgets: BudgetSummary[]): BudgetSummary[] {
  return [...budgets].sort((a, b) => (b.percentUsed ?? -1) - (a.percentUsed ?? -1));
}

/**
 * The month in view: the current one shares the budgets page's cache entry, so the
 * widget is drawn at once and is fresh after a budget is edited there; any other
 * month is measured on its last day, so its spending is that month's, not this one's.
 * Both by the workspace's month rule: under day 25, "December" ends on 24 December.
 */
export function useBudgets(month: string): { budgets: BudgetSummary[]; loaded: boolean } {
  const workspaceId = useWorkspaceId();
  const date = usePresentPeriod().measuredOn(month);
  const { data, isPending } = useQuery({
    queryKey: date ? queryKeys.budgetsAt(workspaceId, date) : queryKeys.budgets(workspaceId),
    queryFn: ({ signal }) => fetchBudgets(signal, date ?? undefined),
    enabled: Boolean(workspaceId),
    select: mostUsed,
    // Another month keeps the bars in place until its figures arrive.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === workspaceId ? previous : undefined,
  });
  // A failed fetch simply shows the empty state.
  return { budgets: data ?? [], loaded: !isPending };
}

interface BudgetSummaryWidgetProps {
  /** The dashboard's month, `YYYY-MM`. */
  month: string;
  monthLabel: string;
}

export function BudgetSummaryWidget({
  month,
  monthLabel,
}: BudgetSummaryWidgetProps): React.JSX.Element | null {
  const t = useIntlayer('budgetSummaryWidget');
  const wideText = useIntlayer('dashboardWideView');
  const { locale } = useLocale();
  const { budgets, loaded } = useBudgets(month);
  const present = usePresentPeriod().current;
  const wide = useIsWideSection();
  const categoryName = useCategoryName();

  // The card holds its place while the budgets load, so the row does not jump.
  if (!loaded) {
    return (
      <DashboardCard
        title={t.title}
        subtitle={monthLabel}
        action={<CardLink href={budgetsHref(month, present, true)}>{t.viewAll}</CardLink>}
      >
        <BudgetRowsSkeleton rows={LOADING_BUDGETS} wide={wide} />
      </DashboardCard>
    );
  }

  const hasBudgets = budgets.length > 0;
  const shown = wide ? budgets : budgets.slice(0, VISIBLE_BUDGETS);
  /** With room: what was spent against what the period allows, and what is left or over. */
  const amounts = (b: BudgetSummary): React.ReactNode => {
    const money = (value: number) => formatMoney(value, b.currency, locale);
    const available = b.availableAmount === undefined ? b.limitAmount : b.availableAmount;
    // A row with no rate leaves the amounts unknown: nothing is claimed about what is left.
    if (available === null || b.spentAmount === null) {
      return <div className="seneca-dashboard__budget-amounts">—</div>;
    }
    const allowed = Number(available);
    const spent = Number(b.spentAmount);
    const rest = allowed - spent;
    return (
      <div className="seneca-dashboard__budget-amounts">
        <span>
          {fillTemplateNodes(String(wideText.spentOfLimit.value), {
            spent: money(spent),
            limit: money(allowed),
          })}
        </span>
        <span className={rest < 0 ? 'seneca-dashboard__amount--negative' : undefined}>
          {fillTemplateNodes(String(rest < 0 ? wideText.over.value : wideText.left.value), {
            amount: money(Math.abs(rest)),
          })}
        </span>
      </div>
    );
  };
  return (
    <DashboardCard
      title={t.title}
      subtitle={monthLabel}
      action={
        <CardLink href={budgetsHref(month, present, hasBudgets)}>
          {hasBudgets ? t.viewAll : t.setUpBudgets}
        </CardLink>
      }
    >
      {/* Which currency is behind the dashes, and where its rate is set. */}
      <MissingRatesBanner missing={budgets.flatMap(b => b.missing ?? [])} />
      {hasBudgets ? (
        <div className={clsx('seneca-dashboard__list', wide && 'seneca-dashboard__list--columns')}>
          {shown.map(b => {
            const tone = budgetTone(b.percentUsed ?? 0);
            return (
              <div key={b.id} className="seneca-dashboard__budget-row">
                <div className="seneca-dashboard__budget-head">
                  <span className="seneca-dashboard__row-primary">
                    {b.category ? categoryName(b.category.name) : b.name}
                  </span>
                  {/* The figure stays neutral; the bar and "over" carry the signal. */}
                  <span className="seneca-dashboard__budget-pct">
                    {b.percentUsed === null ? '—' : `${Math.round(b.percentUsed)}%`}
                  </span>
                </div>
                <div className="seneca-dashboard__budget-bar" data-tone={tone}>
                  <LinearProgress
                    aria-label={b.category ? categoryName(b.category.name) : b.name}
                    variant="determinate"
                    value={Math.min(b.percentUsed ?? 0, 100)}
                    sx={{
                      height: 5,
                      borderRadius: 3,
                      bgcolor: 'var(--icon-badge-bg)',
                      '& .MuiLinearProgress-bar': { bgcolor: TONE_FILL[tone], borderRadius: 3 },
                    }}
                  />
                </div>
                {wide && amounts(b)}
              </div>
            );
          })}
        </div>
      ) : (
        <CardEmpty icon={Wallet}>{t.emptyDescription}</CardEmpty>
      )}
    </DashboardCard>
  );
}
