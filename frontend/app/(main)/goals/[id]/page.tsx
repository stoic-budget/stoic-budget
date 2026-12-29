'use client';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import type React from 'react';
import { useCallback, useMemo, useState } from 'react';
import { MissingRatesBanner } from '@/app/(main)/dashboard/components/MissingRatesBanner';
import { Breadcrumbs } from '@/app/components/ui/breadcrumbs';
import { LoadError } from '@/app/components/ui/load-error';
import { fillTemplateNodes, PrivateAmount } from '@/app/components/ui/private-amount';
import { useIntlayer, useLocale } from '@/app/i18n';
import { FALLBACK_CURRENCY } from '@/app/lib/currency';
import { formatMoney } from '@/app/lib/format-money';
import type { GoalItem, GoalItemPayload } from '@/app/lib/goals-api';
import { MonthStrip } from '../../dashboard/components/MonthStrip';
import { formatMonthParam } from '../../dashboard/helpers/dashboard-url-state';
import { followsAccount } from '../lib/goal-account';
import { GoalAccountCard } from './components/GoalAccountCard';
import { GoalBudgetList } from './components/GoalBudgetList';
import {
  GoalFlowSkeleton,
  GoalItemsSkeleton,
  GoalPlanSkeleton,
} from './components/GoalDetailSkeleton';
import { GoalFlowSankey } from './components/GoalFlowSankey';
import { GoalItemDialog } from './components/GoalItemDialog';
import { GoalItemsCard } from './components/GoalItemsCard';
import { GoalMovementsCard } from './components/GoalMovementsCard';
import { GoalPlanCard } from './components/GoalPlanCard';
import { GoalProgressHeader } from './components/GoalProgressHeader';
import { formatGoalMoment } from './components/goal-dates';
import { useGoalDetail } from './hooks/useGoalDetail';
import { useGoalFlow } from './hooks/useGoalFlow';
import { useGoalItems } from './hooks/useGoalItems';
import { useGoalPlan } from './hooks/useGoalPlan';
import { useMonthParam } from './hooks/useMonthParam';

export default function GoalDetailPage(): React.JSX.Element {
  const params = useParams<{ id: string }>();
  const goalId = params?.id ?? '';
  const t = useIntlayer('goalDetailPage');
  const goalsT = useIntlayer('goalsPage');
  const headerT = useIntlayer('dashboardHeader');
  const { locale } = useLocale();

  const { month, present, changeMonth } = useMonthParam();
  const { data, isPending, error } = useGoalFlow(goalId, formatMonthParam(month));
  const showSkeleton = isPending && !data;
  const plan = useGoalPlan(goalId);
  const items = useGoalItems(goalId);
  const detail = useGoalDetail(goalId);

  // `editing === undefined` means the dialog is closed; null means it is open
  // for a new line. One state instead of an open flag plus a selection, which
  // could otherwise disagree.
  const [editing, setEditing] = useState<GoalItem | null | undefined>(undefined);
  const closeDialog = useCallback(() => setEditing(undefined), []);

  const saveItem = useCallback(
    async (payload: GoalItemPayload) => {
      const saved = editing
        ? await items.updateItem(editing.id, payload)
        : await items.createItem(payload);
      // A refused line keeps the dialog open with what was typed.
      if (saved) setEditing(undefined);
    },
    [editing, items.createItem, items.updateItem],
  );

  const currency = data?.currency ?? FALLBACK_CURRENCY;
  const hasBudgets = (data?.budgets.length ?? 0) > 0;
  const money = useCallback(
    (value: number) => formatMoney(value, currency, locale),
    [currency, locale],
  );

  const chartLabels = useMemo(
    () => ({
      otherMerchants: t.otherMerchants.value,
      planned: t.planned.value,
      actual: t.actual.value,
      overspent: t.overspent.value,
      underspent: t.underspent.value,
    }),
    [t],
  );

  return (
    <Box
      component="main"
      sx={{ px: { xs: 2, md: 4 }, pt: 'var(--seneca-page-top, 24px)', pb: 3, width: '100%' }}
    >
      <Box sx={{ mb: 2 }}>
        <Breadcrumbs parent="/goals" current={data?.goal.name} />
      </Box>

      {error && !isPending && <LoadError spacing={6}>{t.error}</LoadError>}

      {showSkeleton && <GoalFlowSkeleton />}

      {data && (
        <>
          <GoalProgressHeader
            missing={data.missing}
            goal={data.goal}
            purchase={detail.data?.purchase}
            currency={detail.data?.currency}
            labels={{
              reached: goalsT.reached.value,
              remaining: goalsT.remaining.value,
            }}
            locale={locale}
            formatAmount={money}
          />
          {detail.data?.completedAt && (
            <Typography variant="body2" sx={{ color: 'var(--text-muted)', mt: -2, mb: 3 }}>
              {goalsT.completedOn.value.replace(
                '{date}',
                formatGoalMoment(detail.data.completedAt, locale),
              )}
            </Typography>
          )}

          {/* With no budget attached every month is the same zero, so the totals
              and the month strip only appear once there is something to show. */}
          {/* The totals, the tree and the budgets below are dashes without these rates. */}
          <MissingRatesBanner missing={data.missing} />

          <GoalFlowSankey
            data={data}
            title={t.flowTitle}
            subtitle={
              hasBudgets ? (
                <>
                  {t.planned.value}{' '}
                  <PrivateAmount>
                    {data.plannedTotal === null ? '—' : money(data.plannedTotal)}
                  </PrivateAmount>{' '}
                  · {t.actual.value}{' '}
                  <PrivateAmount>
                    {data.actualTotal === null ? '—' : money(data.actualTotal)}
                  </PrivateAmount>
                </>
              ) : undefined
            }
            action={
              hasBudgets && (
                <MonthStrip
                  displayMonth={month}
                  onChange={changeMonth}
                  current={present}
                  locale={locale}
                  labels={{
                    group: headerT.monthStripLabel.value,
                    previousYear: headerT.previousYear.value,
                    nextYear: headerT.nextYear.value,
                  }}
                />
              )
            }
            emptyLabel={t.noBudgets.value}
            emptyAction={
              <Button
                component={Link}
                href={`/budgets?newBudgetGoal=${encodeURIComponent(goalId)}`}
                variant="outlined"
                size="small"
                sx={{ flexShrink: 0 }}
              >
                {t.createBudget}
              </Button>
            }
            labels={chartLabels}
            formatAmount={money}
          />

          {/* Cash carries no category, so it can never appear on the tree. The
              total would otherwise read low with nothing to explain it. */}
          {data.excluded.cashAmount !== 0 && (
            <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mt: 1 }}>
              {fillTemplateNodes(t.cashNote.value, {
                amount: data.excluded.cashAmount === null ? '—' : money(data.excluded.cashAmount),
              })}
            </Typography>
          )}

          {hasBudgets && (
            <GoalBudgetList
              budgets={data.budgets}
              title={t.budgetsTitle}
              nativePeriodLabel={t.nativePeriod}
              locale={locale}
              formatAmount={money}
            />
          )}
        </>
      )}

      {/* План и позиции грузятся отдельными запросами; их скелеты держат место,
          пока не сядут все три. */}
      {/* The plan waits for the goal too: a goal marked done shows none. */}
      {showSkeleton || plan.isPending || detail.isPending ? (
        <GoalPlanSkeleton />
      ) : (
        plan.data &&
        !detail.data?.completedAt && (
          <GoalPlanCard plan={plan.data} locale={locale} formatAmount={money} />
        )
      )}

      {!showSkeleton && detail.data && (
        <GoalAccountCard
          account={detail.data.account}
          goalCurrency={detail.data.currency}
          contributionCount={detail.data.contributions.length}
        />
      )}

      {/* A goal following an account keeps its movements but does not count them. */}
      {!showSkeleton && detail.data && !followsAccount(detail.data) && (
        <GoalMovementsCard
          contributions={detail.data.contributions}
          formatAmount={money}
          removing={detail.removing}
          onRemove={detail.removeContribution}
        />
      )}

      {(showSkeleton || items.isPending) && <GoalItemsSkeleton />}

      {!showSkeleton && items.data && (
        <>
          <GoalItemsCard
            data={items.data}
            locale={locale}
            onAdd={() => setEditing(null)}
            onEdit={setEditing}
            onRemove={items.removeItem}
          />
          <GoalItemDialog
            open={editing !== undefined}
            editing={editing ?? null}
            defaultCurrency={items.data.currency}
            saving={items.isSaving}
            onSave={saveItem}
            onClose={closeDialog}
          />
        </>
      )}
    </Box>
  );
}
