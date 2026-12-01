import { normalizeCurrencyCode } from '../../exchange-rates/currency-converter';

/** The currency a statement states, and the other one its account keeps. */
export interface CurrencyMismatch {
  statementCurrency: string;
  accountCurrency: string;
}

/**
 * A statement whose currency is not its account's (#675): the file said
 * dollars, the account it was uploaded to keeps euros. The rows stay in the
 * statement's currency and count at its rates; this is said, not refused.
 * Nothing when either currency is unknown.
 */
export function currencyMismatch(
  statementCurrency: string | null | undefined,
  accountCurrency: string | null | undefined,
): CurrencyMismatch | null {
  const stated = normalizeCurrencyCode(statementCurrency);
  const own = normalizeCurrencyCode(accountCurrency);
  return stated && own && stated !== own
    ? { statementCurrency: stated, accountCurrency: own }
    : null;
}

/** The parse warning for a mismatch, naming both currencies. */
export function currencyMismatchWarning({
  statementCurrency,
  accountCurrency,
}: CurrencyMismatch): string {
  return `The statement is in ${statementCurrency}, but its account is in ${accountCurrency}: its rows stay in ${statementCurrency}. Move it to an account in ${statementCurrency}, or check the currency the file states`;
}

/** The warning above, whatever the two currencies. */
const MISMATCH_WARNING = /^The statement is in \S+, but its account is in \S+:/;

/**
 * The statement's warnings with the currency one as it stands now: an earlier
 * one goes (the account changed, the rows were rechecked), the current one,
 * if any, is said again.
 */
export function withCurrencyWarning(
  warnings: readonly string[] | undefined,
  mismatch: CurrencyMismatch | null,
): string[] {
  const kept = (warnings ?? []).filter(warning => !MISMATCH_WARNING.test(warning));
  return mismatch ? [...kept, currencyMismatchWarning(mismatch)] : kept;
}
