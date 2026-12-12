'use client';

import Skeleton from '@mui/material/Skeleton';
import Link from 'next/link';
import type React from 'react';
import { useMemo } from 'react';
import { BudgetSummaryWidget } from '@/app/(main)/dashboard/components/BudgetSummaryWidget';
import { SubscriptionsMonthWidget } from '@/app/(main)/dashboard/components/SubscriptionsMonthWidget';
import { parseDateOnly, resolveLocale } from '@/app/(main)/dashboard/helpers/dashboard-helpers';
import { FileUp } from '@/app/components/icons';
import { PrivateAmount } from '@/app/components/ui/private-amount';
import type { DashboardData } from '@/app/hooks/useDashboard';
import { useIntlayer, useLocale } from '@/app/i18n';
import { formatMoney } from '@/app/lib/format-money';
import { AdviceCard } from './AdviceCard';
import { CashFlowCard } from './CashFlowCard';
import { CryptoPortfolioCard } from './CryptoPortfolioCard';
import { computeNet, computeSavingsRate, signTone } from './dashboard-stats.util';
import { GettingStartedCard } from './GettingStartedCard';
import { GoalsProgressCard } from './GoalsProgressCard';
import { biggestDay, elapsedDays, sparkSeries } from './kpi-series';
import { MoneyOwedCard } from './MoneyOwedCard';
import { MonthCloseCard } from './MonthCloseCard';
import { biggestDay, elapsedDays, runningTotals } from './month-days';
import { OverviewLayout } from './OverviewLayout';
import { optInSections } from './opt-in-sections';
import type { KpiSectionId } from './overview-layout';
import { OverviewMonthProvider } from './overview-month';
import { RecentTransactionsCard } from './RecentTransactionsCard';
import { SafeToSpendTile } from './SafeToSpendTile';
import { SpentTile } from './SpentTile';
import { TopPayeesCard } from './TopPayeesCard';
import { CardLink, DashboardCard, KpiCard } from './ui';
import { unratedKpiTiles } from './unrated-kpi-tiles';
import { useShownMonth } from './use-period-label';
import { WorkspaceActivityCard } from './WorkspaceActivityCard';
import { wealthSections } from './wealth-sections';

interface OverviewTabProps {
  data: DashboardData;
  formatAmount: (value: number) => string;
  isLoading?: boolean;
  displayMonth: Date;
}

function monthKey(displayMonth: Date): string {
  return `${displayMonth.getFullYear()}-${String(displayMonth.getMonth() + 1).padStart(2, '0')}`;
}

function monthRangeHref(displayMonth: Date): string {
  return `/statements/submit?month=${monthKey(displayMonth)}`;
}

function signed(value: number, formatAmount: (value: number) => string): string {
  return `${value > 0 ? '+' : value < 0 ? '−' : ''}${formatAmount(Math.abs(value))}`;
}

function OverviewEmptyState(): React.JSX.Element {
  const t = useIntlayer('overviewTab');
  return (
    <div className="seneca-dashboard__empty">
      <span
        className="seneca-dashboard__card-empty-icon seneca-dashboard__card-empty-icon--lg"
        aria-hidden="true"
      >
        <FileUp size={48} />
      </span>
      <h2 className="seneca-dashboard__empty-title">{t.emptyTitle}</h2>
      <p className="seneca-dashboard__empty-desc">{t.emptyDescription}</p>
      <Link href="/statements?openExpenseDrawer=scan" className="seneca-dashboard__empty-cta">
        <FileUp size={16} />
        {t.emptyCta}
      </Link>
    </div>
  );
}

interface KpiTilesProps {
  data: DashboardData;
  formatAmount: (value: number) => string;
  monthLabel: string;
  /** The month shown, `YYYY-MM`. */
  shownMonth: string;
  /** The month shown is the one we are in: its figures are still moving. */
  monthInProgress: boolean;
  isLoading?: boolean;
  /** Formats a `YYYY-MM-DD` day as a short date in the reader's language. */
  formatDay: (day: string) => string;
  /** An amount to the cent, as shown under the pointer. */
  formatExact: (value: number) => string;
  labels: {
    income: string;
    spent: string;
    leftToSpend: string;
    net: string;
    netCaption: string;
    savingsRate: string;
    monthInProgress: string;
    avgPerDay: string;
    biggestDay: string;
  };
}

/** The KPI tiles, each a section of its own that moves on its own. */
function kpiTiles({
  data,
  formatAmount,
  monthLabel,
  shownMonth,
  monthInProgress,
  isLoading,
  formatDay,
  formatExact,
  labels,
}: KpiTilesProps): Record<KpiSectionId, React.ReactNode> {
  const { income30d, expense30d } = data.snapshot;
  // No rate for one of the period's currencies: no figure, a dash (the banner names the currency).
  if (income30d === null || expense30d === null) return unratedKpiTiles(labels, monthLabel);
  const [income, expense] = [income30d, expense30d];
  const net = computeNet(income, expense);
  const savingsRate = computeSavingsRate(income, expense);
  const spinner = isLoading ? <Skeleton variant="text" width={120} /> : null;

  // How the total came about.
  const days = elapsedDays(data);
  // The tile's line: the figure as it built up, with each day under the pointer.
  const line = (pick: Parameters<typeof runningTotals>[1], format = formatExact) => {
    const totals = runningTotals(days, pick);
    return {
      points: totals.map(day => day.total),
      hints: totals.map(day => (
        <>
          {formatDay(day.date)} · <PrivateAmount>{format(day.total)}</PrivateAmount>
        </>
      )),
    };
  };
  const perDay = (total: number) => formatAmount(days.length > 0 ? total / days.length : 0);
  // The day stays readable in privacy mode; only its amount is redacted.
  const dayLine = (best: { date: string; amount: number } | null) =>
    best ? (
      <>
        <PrivateAmount>{formatAmount(best.amount)}</PrivateAmount> · {formatDay(best.date)}
      </>
    ) : (
      '—'
    );
  const split = [
    { label: labels.income, value: formatAmount(income) },
    { label: labels.spent, value: formatAmount(expense) },
  ];
  return {
    'kpi-income': (
      <KpiCard
        label={labels.income}
        value={spinner || formatAmount(income)}
        tone={signTone(income)}
        caption={monthLabel}
        spark={line(p => p.income)}
        details={[
          { label: labels.avgPerDay, value: perDay(income) },
          {
            label: labels.biggestDay,
            value: dayLine(biggestDay(days, p => p.income)),
            plain: true,
          },
        ]}
      />
    ),
    'kpi-spent': (
      <SpentTile
        month={shownMonth}
        leftLabel={labels.leftToSpend}
        spentValue={formatAmount(expense)}
        label={labels.spent}
        lead
        value={spinner || formatAmount(expense)}
        // Spending is not an alarm: the card stays neutral whatever the amount.
        tone="neutral"
        caption={monthLabel}
        spark={line(p => p.expense)}
        details={[
          { label: labels.avgPerDay, value: perDay(expense) },
          {
            label: labels.biggestDay,
            value: dayLine(biggestDay(days, p => p.expense)),
            plain: true,
          },
        ]}
      />
    ),
    'kpi-net': (
      <KpiCard
        label={labels.net}
        value={spinner || signed(net, formatAmount)}
        tone={signTone(net)}
        // What share of income is kept says the same as the net, so it is the net's caption.
        caption={
          savingsRate === null
            ? labels.netCaption
            : `${labels.savingsRate}: ${Math.round(savingsRate)}%`
        }
        // Early in the month most spending is still ahead and the share reads near 100%.
        note={monthInProgress && savingsRate !== null ? labels.monthInProgress : undefined}
        attentionId="kpi:savings-rate"
        spark={line(
          p => p.income - p.expense,
          total => signed(total, formatExact),
        )}
        details={split}
      />
    ),
  };
}

export function OverviewTab({
  data,
  formatAmount,
  isLoading,
  displayMonth,
}: OverviewTabProps): React.JSX.Element {
  const t = useIntlayer('overviewTab');
  const wideText = useIntlayer('dashboardWideView');
  const { locale } = useLocale();
  const { label: monthLabel, inProgress } = useShownMonth(displayMonth);
  const formatDay = useMemo(() => {
    const format = new Intl.DateTimeFormat(resolveLocale(locale), {
      day: 'numeric',
      month: 'short',
    });
    return (day: string) => format.format(parseDateOnly(day));
  }, [locale]);
  const viewAllHref = useMemo(() => monthRangeHref(displayMonth), [displayMonth]);

  // Viewers can't create budgets or goals, so the checklist isn't theirs.
  const gettingStarted = data.role === 'viewer' ? null : <GettingStartedCard />;

  // A workspace that never imported anything gets the onboarding CTA; a month
  // without transactions still shows zeroed KPIs and empty cards. The activity
  // feed stays either way: someone who just joined a household should see that
  // their partner has been working, not an invitation to start from scratch.
  if (!data.dataHealth?.lastUploadDate) {
    return (
      <div className="seneca-dashboard__tab">
        {gettingStarted}
        <OverviewEmptyState />
        <WorkspaceActivityCard />
      </div>
    );
  }

  return (
    <OverviewMonthProvider value={monthKey(displayMonth)}>
      <OverviewLayout
        sections={{
          'getting-started': gettingStarted,
          ...kpiTiles({
            data,
            formatAmount,
            monthLabel,
            shownMonth: monthKey(displayMonth),
            monthInProgress: inProgress,
            isLoading,
            labels: {
              income: t.income.value,
              spent: t.spentLabel.value,
              leftToSpend: t.leftToSpendLabel.value,
              net: t.netLabel.value,
              netCaption: t.netCaption.value,
              savingsRate: t.savingsRateLabel.value,
              monthInProgress: t.monthInProgress.value,
              avgPerDay: wideText.avgPerDay.value,
              biggestDay: wideText.biggestDay.value,
            },
            formatDay,
            formatExact: value => formatMoney(value, data.snapshot.currency, locale),
          }),
          'safe-to-spend': <SafeToSpendTile formatAmount={formatAmount} />,
          'cash-flow': (
            <CashFlowCard
              formatAmount={formatAmount}
              activeMonth={monthKey(displayMonth)}
              days={data.cashFlow}
              unknown={data.snapshot.income30d === null}
            />
          ),
          'month-close': (
            <MonthCloseCard data={data} formatAmount={formatAmount} displayMonth={displayMonth} />
          ),
          crypto: (
            <CryptoPortfolioCard
              formatAmount={formatAmount}
              month={monthKey(displayMonth)}
              monthLabel={monthLabel}
            />
          ),
          'top-categories': (
            <DashboardCard
              title={t.topPayeesTitle}
              subtitle={monthLabel}
              action={
                <CardLink href={`/statements/payees?month=${monthKey(displayMonth)}`}>
                  {t.viewAll}
                </CardLink>
              }
            >
              <TopPayeesCard month={monthKey(displayMonth)} formatAmount={formatAmount} />
            </DashboardCard>
          ),
          'recent-transactions': (
            <RecentTransactionsCard
              transactions={data.recentTransactions ?? []}
              formatAmount={formatAmount}
              viewAllHref={viewAllHref}
            />
          ),
          goals: <GoalsProgressCard month={monthKey(displayMonth)} monthLabel={monthLabel} />,
          ...wealthSections(monthKey(displayMonth), monthLabel),
          budgets: <BudgetSummaryWidget month={monthKey(displayMonth)} monthLabel={monthLabel} />,
          'cash-runway': <SubscriptionsMonthWidget formatAmount={formatAmount} />,
          activity: <WorkspaceActivityCard />,
          'money-owed': (
            <MoneyOwedCard
              payable={data.snapshot.totalPayable}
              overduePayable={data.snapshot.totalOverdue}
              formatAmount={formatAmount}
            />
          ),
          ...optInSections(),
          advice: <AdviceCard />,
        }}
      />
    </OverviewMonthProvider>
  );
}
