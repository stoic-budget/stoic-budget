'use client';

import Typography from '@mui/material/Typography';
import { useIntlayer, useLocale } from '@/app/i18n';
import { usePlanStreak } from '../hooks/usePlanStreak';

/** One quiet line once the plan held for two whole months in a row; nothing otherwise. */
export function BudgetPlanStreak(): React.JSX.Element | null {
  const t = useIntlayer('budgetPlanStreak');
  const { locale } = useLocale();
  const months = usePlanStreak();
  if (months < 2) {
    return null;
  }
  const duration = new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: 'month',
    unitDisplay: 'short',
  }).format(months);
  return (
    <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
      {t.label.value} {duration}
    </Typography>
  );
}
