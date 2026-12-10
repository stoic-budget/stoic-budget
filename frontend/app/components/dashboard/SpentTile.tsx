'use client';

import Skeleton from '@mui/material/Skeleton';
import type React from 'react';
import { budgetTone } from '@/app/(main)/dashboard/components/BudgetSummaryWidget';
import { earliestDay, ratesHref } from '@/app/(main)/dashboard/components/MissingRatesBanner';
import { useIntlayer, useLocale } from '@/app/i18n';
import { formatMoney } from '@/app/lib/format-money';
import { KpiCard, type KpiCardProps } from './ui';
import { useLeftToSpend } from './use-left-to-spend';

interface SpentTileProps extends KpiCardProps {
  /** The month shown, `YYYY-MM`. */
  month: string;
  leftLabel: string;
  /** What was spent, kept as a detail once the tile shows what is left. */
  spentValue: string;
}

const BUDGET_TONE: Record<ReturnType<typeof budgetTone>, KpiCardProps['tone']> = {
  calm: 'neutral',
  near: 'warning',
  over: 'negative',
};

/** How much of the budgets is used, in percent; spending with nothing allowed is over. */
function percentUsed({ spent, allowed }: { spent: number; allowed: number }): number {
  if (allowed > 0) {
    return (spent / allowed) * 100;
  }
  return spent > 0 ? Number.POSITIVE_INFINITY : 0;
}

/**
 * What was spent, until a budget covers the month: from then on what the
 * budgets still allow, with a bar of how much of them is used. Every budget
 * counts, a weekly or yearly one by its days in the month; a budget that
 * starts after the month or ended before it does not.
 */
export function SpentTile({
  month,
  leftLabel,
  spentValue,
  ...spent
}: SpentTileProps): React.JSX.Element {
  const { locale } = useLocale();
  const noRateLabel = useIntlayer('overviewTab').leftToSpendNoRate.value;
  const { left, loaded } = useLeftToSpend(month);
  // Until the budgets are in it is not known which of the two the tile is.
  if (!loaded) {
    return <KpiCard {...spent} value={<Skeleton variant="text" width={120} />} />;
  }
  if (!left?.budgeted) {
    return <KpiCard {...spent} />;
  }
  // A currency with no rate leaves the figures unknown: a dash, no bar, nothing to colour.
  const unknown = left.left === null || left.spent === null || left.allowed === null;
  const used = unknown
    ? 0
    : percentUsed({ spent: left.spent as number, allowed: left.allowed as number });
  const noRate = left.unconverted.length
    ? [{ label: noRateLabel, value: left.unconverted.join(', ') }]
    : [];
  return (
    <KpiCard
      {...spent}
      // The whole tile is the link: with a rate missing it leads to where one is set.
      href={unknown ? ratesHref(earliestDay(left.missing), left.missing) : spent.href}
      label={leftLabel}
      value={left.left === null ? '—' : formatMoney(left.left, left.currency, locale)}
      // The same thresholds as the budgets card: ochre in the last tenth, terracotta past the limit.
      tone={unknown ? undefined : BUDGET_TONE[budgetTone(used)]}
      meter={unknown ? undefined : { percent: used }}
      details={[{ label: spent.label, value: spentValue }, ...noRate, ...(spent.details ?? [])]}
    />
  );
}
