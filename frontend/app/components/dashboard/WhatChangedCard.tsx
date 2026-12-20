'use client';

import type React from 'react';
import { monthRange } from '@/app/(main)/budgets/components/usual-spending';
import { TrendingUp } from '@/app/components/icons';
import { fillTemplateNodes, PrivateAmount } from '@/app/components/ui/private-amount';
import { useIntlayer, useLocale } from '@/app/i18n';
import { formatMoney } from '@/app/lib/format-money';
import { CardEmpty, DashboardCard, ListRow } from './ui';
import { useWhatChanged } from './use-what-changed';

/**
 * The spending categories furthest above and below their usual month, in the
 * last full month. The figures are the category page's own, and the usual month
 * is the average the budget form shows. Off until switched on; nothing while
 * loading or on an error, so a dashboard never shows a half-answer.
 */
export function WhatChangedCard(): React.JSX.Element | null {
  const t = useIntlayer('overviewWidgets');
  const text = useIntlayer('whatChangedCard');
  const { locale } = useLocale();
  const answer = useWhatChanged();
  const data = answer.data;
  // No spending category at all: no month to name, and nothing to say.
  if (!data?.month) {
    return null;
  }
  const money = (amount: number) => formatMoney(amount, data.currency, locale);
  const range = data.from ? monthRange({ amount: 0, from: data.from, to: data.month }, locale) : '';
  const month = monthRange({ amount: 0, from: data.month, to: data.month }, locale);
  const rows = (items: typeof data.up, tone: 'negative' | 'positive') =>
    items.map(item => (
      <ListRow
        key={item.id}
        href={`/categories/${item.id}`}
        primary={item.name}
        secondary={fillTemplateNodes(text.usually.value, { amount: money(item.usual) })}
        trailing={
          <PrivateAmount className={`seneca-dashboard__amount--${tone}`}>
            {money(item.amount)}
          </PrivateAmount>
        }
      />
    ));

  return (
    <DashboardCard
      title={t.sections.whatChanged}
      subtitle={data.enough ? fillTemplateNodes(text.subtitle.value, { month, range }) : month}
    >
      {data.enough ? (
        <>
          {rows(data.up, 'negative')}
          {rows(data.down, 'positive')}
        </>
      ) : (
        <CardEmpty icon={TrendingUp}>{text.empty.value}</CardEmpty>
      )}
    </DashboardCard>
  );
}
