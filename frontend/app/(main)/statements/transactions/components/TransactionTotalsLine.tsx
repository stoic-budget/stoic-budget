'use client';

import type { ReactNode } from 'react';
import { useWorkspaceCurrency } from '@/app/components/transactions/hooks/useRowCurrency';
import { useIntlayer, useLocale } from '@/app/i18n';
import type { TransactionTotals } from '@/app/lib/contracts';
import { formatMoney } from '@/app/lib/format-money';

type Money = { currency: string; spending: number; income: number };

/** One entry per currency: a row with no code of its own is in the workspace's. */
function perCurrency(totals: TransactionTotals, own: string): Money[] {
  const byCurrency = new Map<string, Money>();
  for (const entry of totals.currencies) {
    const currency = entry.currency || own;
    const known = byCurrency.get(currency) ?? { currency, spending: 0, income: 0 };
    known.spending += entry.spending;
    known.income += entry.income;
    byCurrency.set(currency, known);
  }
  return [...byCurrency.values()];
}

/**
 * "−€431.20 spending · +€50.00 income", one figure per currency and never a
 * conversion, then the rows the figures leave out, named. `lead` is what the
 * line is about ("12 selected", "Rows: 340").
 */
export function TransactionTotalsLine({
  lead,
  totals,
}: {
  lead: ReactNode;
  totals: TransactionTotals | undefined;
}) {
  const t = useIntlayer('transactionTotals');
  const { locale } = useLocale();
  const own = useWorkspaceCurrency().toUpperCase();
  if (!totals) {
    return <span>{lead}</span>;
  }
  const money = perCurrency(totals, own);
  const sides = [
    {
      template: t.spending.value,
      sign: '−',
      amounts: money
        .filter(entry => entry.spending !== 0)
        .map(e => [e.currency, e.spending] as const),
    },
    {
      template: t.income.value,
      sign: '+',
      amounts: money.filter(entry => entry.income !== 0).map(e => [e.currency, e.income] as const),
    },
  ];
  const parts = sides
    .filter(side => side.amounts.length > 0)
    .map(side =>
      side.template.replace(
        '{{amount}}',
        side.amounts
          .map(
            ([currency, value]) =>
              `${value < 0 ? '+' : side.sign}${formatMoney(Math.abs(value), currency, locale)}`,
          )
          .join(' · '),
      ),
    );
  const notes = [
    [totals.transfers, t.transfers.value],
    [totals.unconfirmed, t.unconfirmed.value],
    [totals.excluded, t.excluded.value],
  ] as const;
  const moved = totals.movedToOwn.map(({ currency, amount }) =>
    formatMoney(Math.abs(amount), currency || own, locale),
  );
  return (
    <span>
      {[lead, ...parts].flatMap((part, index) => (index === 0 ? [part] : [' · ', part]))}
      {notes
        .filter(([count]) => count > 0)
        .map(([count, template]) => (
          <span key={template} style={{ color: 'var(--text-muted)' }}>
            {' · '}
            {template.replace('{{count}}', String(count))}
          </span>
        ))}
      {moved.length > 0 && (
        <span style={{ color: 'var(--text-muted)' }}>
          {' · '}
          {t.movedToOwn.value.replace('{{amount}}', moved.join(' · '))}
        </span>
      )}
    </span>
  );
}
