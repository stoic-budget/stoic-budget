import { MonthBars } from '@/app/components/charts/MonthBars';
import type { PayeeSummary } from '@/app/lib/contracts';

/** Twelve quiet bars: what went to the payee each month, or came from it when nothing went. */
export function PayeeMonthBars({
  summary,
  tone,
}: {
  summary: PayeeSummary;
  tone: string;
}): React.JSX.Element {
  // Which side leads comes from the payments counted, so a dash for the year does not flip it.
  const spends = summary.spentCount > 0;
  return (
    <MonthBars
      months={summary.months.map(month => ({
        month: month.month,
        value: spends ? month.spent : month.received,
      }))}
      currency={summary.currency}
      tone={tone}
    />
  );
}
