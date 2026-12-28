/**
 * Shared currency formatting utilities used across transaction and analytics views.
 */

import { FALLBACK_CURRENCY, minorUnitsOf } from '@/app/lib/currency';
import { resolveLocaleTag } from '@/app/lib/user-format';
import { readStoredFormatPreferences } from '@/app/lib/user-format-store';

/**
 * Maps app locale keys to BCP 47 locale strings for Intl.NumberFormat.
 * Delegates to the shared resolver so money and dates cannot drift apart.
 */
export const resolveLocale = (locale?: string): string => resolveLocaleTag(locale);

/**
 * Validates and normalises a currency code to a 3-letter ISO 4217 uppercase string.
 * Returns `fallback` if the input is empty or invalid.
 */
export const resolveCurrencyCode = (
  currency: string | null | undefined,
  fallback = FALLBACK_CURRENCY,
): string => {
  const normalized = String(currency ?? '')
    .trim()
    .toUpperCase();
  return /^[A-Z]{3}$/.test(normalized) ? normalized : fallback;
};

/**
 * Intl's compact notation tops out at "T" (10^12) and just appends more digits
 * past that (e.g. "1,000,000T"), so past this magnitude it stops being compact.
 */
export const COMPACT_NOTATION_CEILING = 1e15;

/**
 * Formats a numeric `value` as a localised currency string.
 *
 * @param value     - Numeric amount to format.
 * @param currency  - ISO 4217 currency code (e.g. 'EUR', 'USD').
 * @param locale    - App locale key ('en' | 'ru' | 'kk').  Defaults to 'en'.
 */
export const formatMoney = (
  value: number,
  currency: string,
  locale = 'en',
  options: { fractionDigits?: number; notation?: 'standard' | 'compact' } = {},
): string => {
  if (Number.isNaN(value)) return '—';
  const requested = options.notation ?? 'standard';
  const notation =
    requested === 'compact' && Math.abs(value) >= COMPACT_NOTATION_CEILING
      ? 'scientific'
      : requested;
  const stated = String(currency ?? '')
    .trim()
    .toUpperCase();
  // Only an empty currency is the fallback's; a code that is not a currency stays itself.
  if (stated && !/^[A-Z]{3}$/.test(stated)) {
    const compact = options.notation === 'compact' && Math.abs(value) < COMPACT_NOTATION_CEILING;
    const tiny = value !== 0 && Math.abs(value) < 0.01;
    const digits = options.fractionDigits ?? (compact ? 1 : tiny ? 8 : 2);
    const figure = new Intl.NumberFormat(resolveLocale(locale), {
      notation: compact ? 'compact' : 'standard',
      minimumFractionDigits: compact ? 0 : Math.min(digits, 2),
      maximumFractionDigits: digits,
    }).format(value);
    return `${figure} ${stated}`;
  }
  const code = resolveCurrencyCode(currency);
  // The currency's own minor units: 12.345 KWD, ¥1,500, €12.50 (#1139).
  const minorUnits = minorUnitsOf(code);
  const requestedDigits = options.fractionDigits ?? (notation === 'standard' ? minorUnits : 1);
  // With rounding turned off in settings, whole units become cents (fils for
  // KWD). Compact axis labels and a finer precision someone asked for stay.
  const fractionDigits =
    notation === 'standard' && readStoredFormatPreferences().roundAmounts === false
      ? Math.max(requestedDigits, minorUnits)
      : requestedDigits;
  return new Intl.NumberFormat(resolveLocale(locale), {
    style: 'currency',
    currency: code,
    notation,
    minimumFractionDigits: notation === 'standard' ? fractionDigits : 0,
    maximumFractionDigits: fractionDigits,
  }).format(value);
};

/**
 * The currency sign `formatMoney` writes in this language, and whether it follows the figure:
 * "€" before it in English and after it in German ("12,50 €"), "CA$" or "$CA" for Canadian dollars.
 */
export const moneySign = (currency: string, locale = 'en'): { sign: string; after: boolean } => {
  const stated = String(currency ?? '')
    .trim()
    .toUpperCase();
  // A code that is not a currency follows the figure, as `formatMoney` writes it.
  if (stated && !/^[A-Z]{3}$/.test(stated)) return { sign: stated, after: true };
  const parts = new Intl.NumberFormat(resolveLocale(locale), {
    style: 'currency',
    currency: resolveCurrencyCode(currency),
  }).formatToParts(1);
  const at = parts.findIndex(part => part.type === 'currency');
  const figure = parts.findIndex(part => part.type === 'integer');
  return { sign: parts[at]?.value ?? stated, after: at > figure };
};

/** A stored exchange rate with the four decimals its column keeps. */
export const formatStoredRate = (rate: number | string, locale?: string): string =>
  Number(rate).toLocaleString(resolveLocale(locale), {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  });

/** An amount in the page's format, or a dash for one that is unknown (a currency with no rate). */
export const moneyOrDash = <A extends unknown[]>(
  value: number | null,
  format: (amount: number, ...rest: A) => string,
  ...rest: A
): string => (value === null ? '—' : format(value, ...rest));

/** "$0", "-$20.04": cents only when there are any, in the locale as given (the tax pages). */
export function formatWholeOrCents(value: number, currency: string, locale: string): string {
  const digits = minorUnitsOf(currency || 'USD');
  const whole = Math.round(value * 10 ** digits) % 10 ** digits === 0;
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: currency || 'USD',
      minimumFractionDigits: whole ? 0 : digits,
      maximumFractionDigits: whole ? 0 : digits,
    }).format(value === 0 ? 0 : value);
  } catch {
    return `${value.toFixed(whole ? 0 : digits)} ${currency}`;
  }
}
