'use client';

import Skeleton from '@mui/material/Skeleton';
import { useMemo } from 'react';
import { MissingRatesBanner } from '@/app/(main)/dashboard/components/MissingRatesBanner';
import type { DonutSlice } from '@/app/components/charts/CategoryDonut';
import { categoryTones } from '@/app/components/charts/chart-theme';
import { LazyCategoryDonut } from '@/app/components/charts/lazy-charts';
import { PRIVATE_CLASS } from '@/app/components/ui/private-amount';
import { useIntlayer, useLocale } from '@/app/i18n';
import type { TransactionsOverview } from '@/app/lib/contracts';
import { formatWholeOrCents } from '@/app/lib/format-money';
import { useCategoryName } from '@/app/lib/use-category-name';
import {
  NO_ACCOUNT_SLICE,
  type OverviewSlice,
  rollUpSlices,
  UNCATEGORIZED_SLICE,
} from '../all-transactions';

// The donut's ring (outer 90%, inner 56% of its 220px box), cut out of a disc.
const DONUT_RING_SX = { mask: 'radial-gradient(circle, transparent 61px, black 62px)' };

type Labels = { uncategorized: string; noAccount: string; other: string };

function PieCard({
  loading,
  title,
  slices,
  formatAmount,
  emptyLabel,
  notes = [],
}: {
  loading: boolean;
  title: string;
  slices: DonutSlice[];
  formatAmount: (value: number) => string;
  emptyLabel: string;
  /** What the pie leaves out, named under it. */
  notes?: string[];
}): React.JSX.Element {
  return (
    <section className="seneca-all-tx__card seneca-all-tx__pie" aria-label={title}>
      <h2 className="seneca-all-tx__card-title">{title}</h2>
      <div className="seneca-all-tx__pie-body">
        {loading ? (
          <div className="seneca-all-tx__donut seneca-all-tx__donut--loading" aria-hidden="true">
            <Skeleton variant="circular" width={198} height={198} sx={DONUT_RING_SX} />
          </div>
        ) : slices.length === 0 ? (
          <p className="seneca-all-tx__muted">{emptyLabel}</p>
        ) : (
          <>
            <div className="seneca-all-tx__donut">
              <LazyCategoryDonut slices={slices} formatAmount={formatAmount} />
            </div>
            {/* The pie has no labels; its figures are here for screen readers. */}
            <ul className="u-visually-hidden">
              {slices.map(slice => (
                <li key={slice.key} className={PRIVATE_CLASS}>
                  {slice.name}: {formatAmount(slice.value)}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      {loading
        ? null
        : notes.map(note => (
            <p key={note} className={`seneca-all-tx__pie-note ${PRIVATE_CLASS}`}>
              {note}
            </p>
          ))}
    </section>
  );
}

function toDonut(
  slices: readonly OverviewSlice[],
  nameOf: (slice: OverviewSlice) => string,
  other: string,
): DonutSlice[] {
  const rolled = rollUpSlices(slices);
  // Tones follow the slice, not its rank this month (see categoryTones).
  const tones = categoryTones(rolled.map(slice => ({ key: slice.key, isOther: slice.isOther })));
  return rolled.map((slice, index) => ({
    key: slice.key,
    name: slice.isOther ? other : nameOf(slice),
    value: slice.value,
    color: tones[index],
  }));
}

/** Spending by category, source accounts and destination accounts of the period, side by side. */
export function OverviewPies({
  loading = false,
  overview,
  formatAmount,
  filtered = false,
}: {
  /** Each card draws an empty ring while the figures load. */
  loading?: boolean;
  /** A filter is on: the list's own totals name the income of the rows it holds. */
  filtered?: boolean;
  overview: TransactionsOverview | undefined;
  formatAmount: (value: number) => string;
}): React.JSX.Element {
  const t = useIntlayer('allTransactionsPage');
  const { locale } = useLocale();
  const categoryName = useCategoryName();
  const labels: Labels = {
    uncategorized: t.uncategorized.value,
    noAccount: t.noAccount.value,
    other: t.other.value,
  };

  // No rate, no figure: a pie of the rows that did convert would read as the whole.
  const unrated = (overview?.missing.length ?? 0) > 0;
  const pies = useMemo(() => {
    const category = (slice: OverviewSlice) =>
      slice.key === UNCATEGORIZED_SLICE || !slice.name
        ? labels.uncategorized
        : categoryName(slice.name);
    const account = (slice: OverviewSlice) =>
      slice.key === NO_ACCOUNT_SLICE || !slice.name ? labels.noAccount : slice.name;
    if (unrated) {
      return { categories: [], sources: [], destinations: [] };
    }
    return {
      categories: toDonut(overview?.categories ?? [], category, labels.other),
      sources: toDonut(overview?.sources ?? [], account, labels.other),
      destinations: toDonut(overview?.destinations ?? [], account, labels.other),
    };
  }, [overview, unrated, categoryName, labels.uncategorized, labels.noAccount, labels.other]);

  // The pie is spending only: what it leaves out is named under it, not left to be guessed. The
  // notes give exact amounts, cents only when there are any, so €0.40 never reads as €0.
  const exact = (value: number) => formatWholeOrCents(value, overview?.currency ?? '', locale);
  const notes: string[] = [];
  // With a filter on, the income under the list counts the filtered rows; this one would contradict it.
  const income = unrated || filtered ? null : (overview?.income ?? null);
  if (income !== null && income > 0) {
    notes.push(t.incomeNotInPie.value.replace('{{amount}}', exact(income)));
  }
  const refunds = unrated ? [] : (overview?.netRefunds ?? []);
  if (refunds.length > 0) {
    const total = refunds.reduce((sum, slice) => sum + slice.value, 0);
    const names = refunds.map(slice =>
      slice.key === UNCATEGORIZED_SLICE || !slice.name
        ? labels.uncategorized
        : categoryName(slice.name),
    );
    const list = new Intl.ListFormat(locale, { type: 'conjunction' }).format(names);
    notes.push(
      t.refundsNotInPie.value.replace('{{amount}}', exact(total)).replace('{{categories}}', list),
    );
  }

  return (
    <>
      <MissingRatesBanner missing={overview?.missing} />
      <div className="seneca-all-tx__pies">
        <PieCard
          loading={loading}
          title={t.spendingByCategory.value}
          slices={pies.categories}
          formatAmount={formatAmount}
          emptyLabel={unrated ? '—' : t.noData.value}
          notes={notes}
        />
        <PieCard
          loading={loading}
          title={t.sourceAccounts.value}
          slices={pies.sources}
          formatAmount={formatAmount}
          emptyLabel={unrated ? '—' : t.noData.value}
        />
        <PieCard
          loading={loading}
          title={t.destinationAccounts.value}
          slices={pies.destinations}
          formatAmount={formatAmount}
          emptyLabel={unrated ? '—' : t.noData.value}
        />
      </div>
    </>
  );
}
