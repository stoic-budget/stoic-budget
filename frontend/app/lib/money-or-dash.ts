/** An amount in the page's format, or a dash for one that is unknown (a currency with no rate). */
export const moneyOrDash = (value: number | null, format: (amount: number) => string): string =>
  value === null ? '—' : format(value);
