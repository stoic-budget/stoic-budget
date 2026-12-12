const formatterCache = new Map<string, Intl.NumberFormat>();

function getFormatter(locale: string): Intl.NumberFormat {
  const cached = formatterCache.get(locale);
  if (cached) {
    return cached;
  }

  // Every app locale code (ru, en, kk, ...) is a valid Intl tag on its own —
  // no region suffix needed — so this never throws for a supported locale.
  const formatter = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  formatterCache.set(locale, formatter);
  return formatter;
}

/** Defaults to 'ru' to keep every existing call site (which predates
 * per-user locale support) formatted exactly as before. */
export function formatMoney(value: number | null | undefined, locale = 'ru'): string {
  if (value == null) {
    return '';
  }
  return getFormatter(locale).format(value);
}

/** The amount, or a dash for one that is unknown (a currency with no rate). */
export function moneyOrDash(value: number | null, locale = 'ru'): string {
  return value === null ? '—' : formatMoney(value, locale);
}

/**
 * An amount with its currency in the reader's locale ("€12.50", "¥1,500"), at the digits the
 * currency has, or none with `wholeUnits`. Throws on a code Intl does not know: callers say what
 * to print then.
 */
export function formatCurrency(
  value: number,
  currency: string,
  locale: string,
  options: { wholeUnits?: boolean } = {},
): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    ...(options.wholeUnits ? { maximumFractionDigits: 0 } : {}),
  }).format(value);
}
