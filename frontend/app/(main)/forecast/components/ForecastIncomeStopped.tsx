'use client';

import { Kpi } from '@/app/components/ui/kpi';
import { useCurrencyDisplay } from '@/app/contexts/CurrencyDisplayContext';
import { useIntlayer, useLocale } from '@/app/i18n';
import { formatMoney } from '@/app/lib/format-money';
import { plural } from '@/app/lib/plural';
import type { KnownForecast } from './forecast-known';
import { incomeStopped, incomeStoppedText } from './income-stopped';

/** The home Forecast's one more figure: months the money would last with no income. */
export function ForecastIncomeStopped({ data }: { data: KnownForecast }) {
  const t = useIntlayer('forecastIncomeStopped');
  const { locale } = useLocale();
  const { workspaceCurrency } = useCurrencyDisplay();
  const result = incomeStopped(data.openingBalance, data.everydayMonthly);
  if (!result) {
    return null;
  }
  const amount = formatMoney(data.everydayMonthly, data.currency ?? workspaceCurrency, locale, {
    fractionDigits: 0,
  });
  return (
    <Kpi
      label={t.label.value}
      value={incomeStoppedText(result, locale)}
      note={plural(locale, data.monthsObserved, {
        one: t.noteOne.value,
        two: t.noteTwo.value,
        few: t.noteFew.value,
        many: t.noteMany.value,
      }).replace('{{amount}}', amount)}
    />
  );
}
