import { readTypedMoney } from '@/app/lib/typed-money';

/** The contract's bounds for `BalanceCheckBody.balance`: finite, strictly inside ±10^13. */
const LIMIT = 1e13;

/**
 * The balance as typed into the number the API takes, or null when it cannot
 * be read one way only. Reads `1234.56`, `1234,56`, `1,234.56`, `1.234,56`,
 * `1 234,56`, `-1,000`; anything else (`1,2,3`, `12.34.5`, `1,23,456`) is
 * refused rather than guessed. For a debt the person types what is owed; the
 * API keeps a debt below zero, as the opening balance does.
 */
export function parseBankBalance(text: string, isDebt: boolean, currency?: string): number | null {
  // A bank figure starts and ends with a digit: ".5" or "1." is half typed.
  const value = /^([-−–]\s*)?\d([\s\S]*\d)?$/.test(text.trim())
    ? readTypedMoney(text, currency, { grouped: true, signed: true, minorOnly: true })
    : null;
  if (value === null || Math.abs(value) >= LIMIT) {
    return null;
  }
  return isDebt ? -value : value;
}

export { localToday } from '@/app/lib/local-today';
