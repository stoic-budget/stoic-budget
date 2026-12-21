'use client';

import Skeleton from '@mui/material/Skeleton';
import type React from 'react';
import { budgetTone } from '@/app/(main)/dashboard/components/BudgetSummaryWidget';
import { earliestDay, ratesHref } from '@/app/(main)/dashboard/components/MissingRatesBanner';
import { useIntlayer, useLocale } from '@/app/i18n';
import { formatMoney } from '@/app/lib/format-money';
import { localToday } from '@/app/lib/local-today';
import { formatStoredDate } from '@/app/lib/user-format-store';
import { KpiCard, type KpiCardProps } from './ui';
import { useLeftToSpend } from './use-left-to-spend';

interface SpentTileProps extends KpiCardProps {
  /** The month shown, `YYYY-MM`. */
  month: string;
  leftLabel: string;
  /** Money in filed under spending, said when it took spending below zero; else absent. */
  refunded?: string;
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
  refunded,
  ...spent
}: SpentTileProps): React.JSX.Element {
  const { locale } = useLocale();
  const t = useIntlayer('overviewTab');
  const { left, loaded } = useLeftToSpend(month);
  // Until the budgets are in it is not known which of the two the tile is.
  if (!loaded) {
    return <KpiCard {...spent} value={<Skeleton variant="text" width={120} />} />;
  }
  // Spending below zero is not a mistake of the tile: money in was filed under a spending category.
  const refundRow = refunded ? [{ label: t.refundedInSpendingLabel.value, value: refunded }] : [];
  if (!left?.budgeted) {
    return <KpiCard {...spent} details={[...(spent.details ?? []), ...refundRow]} />;
  }
  // A currency with no rate leaves the figures unknown: a dash, no bar, nothing to colour.
  const unknown = left.left === null || left.spent === null || left.allowed === null;
  const used = unknown
    ? 0
    : percentUsed({ spent: left.spent as number, allowed: left.allowed as number });
  // What the tile is left of, and until when: the last day it counts.
  const budgetedLines =
    left.allowed === null || !left.periodEnd
      ? []
      : [
          { label: t.budgetedLabel.value, value: formatMoney(left.allowed, left.currency, locale) },
          {
            label: t.budgetedUntilLabel.value,
            value: formatStoredDate(left.periodEnd),
            plain: true,
          },
        ];
  const noRate = left.unconverted.length
    ? [{ label: t.leftToSpendNoRate.value, value: left.unconverted.join(', ') }]
    : [];
  // A budget's limit is asked at its period's last day, often still ahead: a rate is set for today.
  const day = earliestDay(left.missing);
  const rateDay = day && day > localToday() ? localToday() : day;
  return (
    <KpiCard
      {...spent}
      // The whole tile is the link: with a rate missing it leads to where one is set.
      href={unknown ? ratesHref(rateDay, left.missing) : spent.href}
      label={leftLabel}
      value={left.left === null ? '—' : formatMoney(left.left, left.currency, locale)}
      // The same thresholds as the budgets card: ochre in the last tenth, terracotta past the limit.
      tone={unknown ? undefined : BUDGET_TONE[budgetTone(used)]}
      meter={unknown ? undefined : { percent: used }}
      // Every figure is the budgets' now: no line or detail of all spending beside them.
      spark={undefined}
      details={[
        {
          label: t.spentInBudgetsLabel.value,
          value: left.spent === null ? '—' : formatMoney(left.spent, left.currency, locale),
        },
        ...budgetedLines,
        ...noRate,
        ...refundRow,
      ]}
    />
  );
}
