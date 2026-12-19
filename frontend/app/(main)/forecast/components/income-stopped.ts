export type IncomeStopped =
  | { kind: 'months'; months: number }
  | { kind: 'overTenYears' }
  | { kind: 'underOne' };

const MAX_MONTHS = 120;

/**
 * How long the money would last on everyday spending alone: the balance of the
 * counted accounts over that spending a month. Nothing without spending to divide by,
 * or when there is no money.
 */
export function incomeStopped(balance: number, everydayMonthly: number): IncomeStopped | null {
  if (!(everydayMonthly > 0) || !(balance > 0)) {
    return null;
  }
  const months = balance / everydayMonthly;
  if (months >= MAX_MONTHS) {
    return { kind: 'overTenYears' };
  }
  const rounded = Math.round(months);
  return rounded < 1 ? { kind: 'underOne' } : { kind: 'months', months: rounded };
}

/** `≈ 7 months`, `< 1 month`, `> 10 years`, in the reader's language. */
export function incomeStoppedText(result: IncomeStopped, locale: string): string {
  const unit = (value: number, name: 'month' | 'year') =>
    new Intl.NumberFormat(locale, { style: 'unit', unit: name, unitDisplay: 'long' }).format(value);
  switch (result.kind) {
    case 'months':
      return `≈ ${unit(result.months, 'month')}`;
    case 'underOne':
      return `< ${unit(1, 'month')}`;
    case 'overTenYears':
      return `> ${unit(10, 'year')}`;
  }
}
