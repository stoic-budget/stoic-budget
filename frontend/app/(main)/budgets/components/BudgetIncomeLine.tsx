'use client';

import Typography from '@mui/material/Typography';
import { PrivateAmount } from '@/app/components/ui/private-amount';
import { useDashboard } from '@/app/hooks/useDashboard';
import { useIntlayer, useLocale } from '@/app/i18n';
import { formatMoney } from '@/app/lib/format-money';
import { monthlyBudgetTotal } from '../helpers/income-line';
import type { BudgetItem } from '../hooks/useBudgetsPage';

/**
 * One quiet line above the list: this month's income against what the monthly
 * budgets hold. A figure, not a method: nothing here assigns money anywhere.
 */
export function BudgetIncomeLine({ budgets }: { budgets: BudgetItem[] }): React.JSX.Element | null {
  const t = useIntlayer('budgetIncomeLine');
  const { locale } = useLocale();
  // No date: the period today falls in, as the budgets measure it.
  const { data } = useDashboard('month');
  if (!data) return null;
  const { currency } = data.snapshot;
  // An empty period makes the dashboard show the latest month with data: this one had none.
  const income = data.effectiveEndDate ? 0 : data.snapshot.income30d;
  const { total, count } = monthlyBudgetTotal(budgets, currency);
  if (count === 0) return null;
  const money = (amount: number | null): React.ReactNode =>
    amount === null ? (
      '—'
    ) : (
      <PrivateAmount>{formatMoney(amount, currency, locale, { fractionDigits: 0 })}</PrivateAmount>
    );
  if (income === 0) {
    return (
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        {t.none.value}
      </Typography>
    );
  }
  const free = income === null || total === null ? null : income - total;
  const over = free !== null && free < 0;
  return (
    <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
      {t.income.value} {money(income)} · {t.inBudgets.value} {money(total)} ·{' '}
      {over ? t.over.value : t.free.value} {money(free === null ? null : Math.abs(free))}
    </Typography>
  );
}
