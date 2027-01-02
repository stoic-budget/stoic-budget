'use client';

import type React from 'react';
import { MissingRatesBanner } from '@/app/(main)/dashboard/components/MissingRatesBanner';
import { habitMissingRates } from '@/app/(main)/subscriptions/habits/habit-missing';
import { useHabits } from '@/app/(main)/subscriptions/habits/hooks/useHabits';
import { fillTemplateNodes, PrivateAmount } from '@/app/components/ui/private-amount';
import { useIntlayer, useLocale } from '@/app/i18n';
import { formatMoney } from '@/app/lib/format-money';
import { iconComponentFor } from '@/app/lib/icons/icon-component';
import { iconName } from '@/app/lib/icons/icon-value';
import { useOverviewMonth } from './overview-month';
import { useIsWideSection } from './section-span';
import { CardLink, DashboardCard, ListRow } from './ui';

/** Habits listed when the card shares its row; the rest are on the habits page. */
const HALF_HABITS = 5;

/**
 * The viewer's habits in the month the Overview shows: what each came to,
 * against an average month, and how long since the last purchase. Off until
 * switched on, and nothing at all for someone with no habits: a dashboard is
 * looked at over a shoulder more often than any other page.
 */
export function HabitsCard(): React.JSX.Element | null {
  const t = useIntlayer('overviewWidgets');
  const habitsText = useIntlayer('habitsPage');
  const { locale } = useLocale();
  const shown = useOverviewMonth();
  const habits = useHabits(shown?.month ?? null);
  const wide = useIsWideSection();
  const list = habits.data ?? [];
  if (list.length === 0) {
    return null;
  }
  return (
    <DashboardCard
      title={t.sections.habits}
      subtitle={shown?.label}
      action={<CardLink href="/subscriptions/habits">{t.allHabits}</CardLink>}
    >
      <MissingRatesBanner missing={habitMissingRates(list)} />
      {list.slice(0, wide ? list.length : HALF_HABITS).map(habit => {
        const Icon = iconComponentFor(iconName(habit.icon) ?? 'tag');
        const money = (amount: number) => formatMoney(amount, habit.currency, locale);
        const since =
          habit.daysSince === null
            ? habitsText.never.value
            : habitsText.daysWithout.value.replace('{count}', String(habit.daysSince));
        return (
          <ListRow
            key={habit.id}
            href={`/tags/${habit.id}`}
            leading={
              <span className="seneca-habit__icon" aria-hidden="true">
                <Icon size={18} />
              </span>
            }
            primary={habit.name}
            secondary={
              <>
                {fillTemplateNodes(habitsText.average.value, {
                  amount: habit.averageMonth === null ? '—' : money(habit.averageMonth),
                })}
                {` · ${since}`}
              </>
            }
            trailing={
              <PrivateAmount>
                {habit.thisMonth === null ? '—' : money(habit.thisMonth)}
              </PrivateAmount>
            }
          />
        );
      })}
    </DashboardCard>
  );
}
