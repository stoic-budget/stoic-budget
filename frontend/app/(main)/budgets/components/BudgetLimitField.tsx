'use client';

import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { useCategorySummary } from '@/app/(main)/categories/hooks/useCategoryDetail';
import { NumberAmountField } from '@/app/components/ui/amount-text-field';
import { useIntlayer, useLocale } from '@/app/i18n';
import { roundToScale } from '@/app/lib/contracts/money/minor';
import { formatMoney } from '@/app/lib/format-money';
import { monthRange, usualSpending } from './usual-spending';

/** The limit of a budget, with what the category usually costs a month as a reference. */
export function BudgetLimitField({
  value,
  onChange,
  categoryId,
  categoryName,
  currency,
  periodType,
}: {
  value: number;
  onChange: (value: number) => void;
  categoryId: string;
  categoryName: string;
  currency: string;
  periodType: string;
}): React.JSX.Element {
  const t = useIntlayer('budgetsPage');
  const usual = useIntlayer('budgetUsualSpending');
  const { locale } = useLocale();
  const summary = useCategorySummary(categoryId);
  // A monthly figure says nothing about a weekly or yearly limit, nor in another currency.
  const reference =
    periodType === 'monthly' && summary.data?.currency.toUpperCase() === currency.toUpperCase()
      ? usualSpending(summary.data)
      : null;
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      <NumberAmountField
        label={t.fieldLimitAmount.value}
        value={value}
        onChange={onChange}
        currency={currency}
        fullWidth
      />
      {reference && (
        <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>
          {usual.hint.value
            .replace('{{amount}}', formatMoney(reference.amount, currency, locale))
            .replace('{{category}}', categoryName)
            .replace('{{months}}', monthRange(reference, locale))}{' '}
          <Button
            size="small"
            variant="text"
            sx={{ minWidth: 0, p: 0, verticalAlign: 'baseline' }}
            onClick={() => onChange(roundToScale(reference.amount, currency))}
          >
            {usual.use.value}
          </Button>
        </Typography>
      )}
    </div>
  );
}
