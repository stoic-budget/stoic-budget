import { formatStoredDateWithOptions } from '@/app/lib/user-format-store';
import { fill } from './ForecastUpcomingHeader';
import type { KnownForecast } from './forecast-known';

/** `short`: goes negative, or lasts under three months; `lasting`: months left; `growing`: neither. */
export type RunwayStatus = 'short' | 'lasting' | 'growing';

/**
 * What a business reads first about its money. The first day in the year ahead
 * that the balance goes negative comes before the pace of that year, which can
 * end higher, or be many months from zero on average, and still run out next
 * month (a large bill). It is one day whatever the horizon; past the horizon,
 * where the chart does not reach, it carries its year.
 */
export function runwayHeadline(
  data: Pick<KnownForecast, 'shortfallDate' | 'runwayShortfallDate' | 'runwayMonths'>,
  t: Record<'shortfallOn' | 'runwayGrowing' | 'runwayMonths', { value: string }>,
  locale: string,
): { text: string; status: RunwayStatus } {
  const day = data.shortfallDate ?? data.runwayShortfallDate;
  if (day) {
    const date = formatStoredDateWithOptions(day, {
      day: 'numeric',
      month: 'short',
      year: data.shortfallDate ? undefined : 'numeric',
    });
    const text = fill(t.shortfallOn.value, { date });
    return { text: text.charAt(0).toLocaleUpperCase(locale) + text.slice(1), status: 'short' };
  }
  if (data.runwayMonths === null) return { text: t.runwayGrowing.value, status: 'growing' };
  const months = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  return {
    text: fill(t.runwayMonths.value, { months: months.format(data.runwayMonths) }),
    status: data.runwayMonths < 3 ? 'short' : 'lasting',
  };
}
