import { fill } from './ForecastUpcomingHeader';
import type { KnownForecast } from './forecast-known';

/** `short`: goes negative, or lasts under three months; `lasting`: months left; `growing`: neither. */
export type RunwayStatus = 'short' | 'lasting' | 'growing';

/**
 * What a business reads first about its money. The day the balance goes
 * negative comes before the pace of the year, which can end higher, or be many
 * months from zero on average, and still run out next month (a large bill).
 */
export function runwayHeadline(
  data: Pick<KnownForecast, 'shortfallDate' | 'runwayMonths'>,
  t: Record<'shortfallOn' | 'runwayGrowing' | 'runwayMonths', { value: string }>,
  locale: string,
  formatDate: (date: string) => string,
): { text: string; status: RunwayStatus } {
  if (data.shortfallDate) {
    const text = fill(t.shortfallOn.value, { date: formatDate(data.shortfallDate) });
    return { text: text.charAt(0).toLocaleUpperCase(locale) + text.slice(1), status: 'short' };
  }
  if (data.runwayMonths === null) return { text: t.runwayGrowing.value, status: 'growing' };
  const months = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  return {
    text: fill(t.runwayMonths.value, { months: months.format(data.runwayMonths) }),
    status: data.runwayMonths < 3 ? 'short' : 'lasting',
  };
}
