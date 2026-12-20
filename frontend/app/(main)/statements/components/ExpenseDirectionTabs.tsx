'use client';

import { TextTabs } from '@/app/components/ui/text-tabs';
import { useIntlayer } from '@/app/i18n';
import type { MoneyDirection } from './hooks/useMoneyDirection';

/** Money out / Money in, at the top of manual entry. */
export function ExpenseDirectionTabs({
  direction,
  onChange,
}: {
  direction: MoneyDirection;
  onChange: (direction: MoneyDirection) => void;
}): React.JSX.Element {
  const t = useIntlayer('expenseDirection');
  return (
    <TextTabs
      ariaLabel={t.label.value}
      value={direction}
      onChange={onChange}
      options={[
        { value: 'out', label: t.out.value },
        { value: 'in', label: t.in.value },
      ]}
    />
  );
}
