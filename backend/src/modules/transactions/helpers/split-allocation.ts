import { roundHalfAwayFromZero, roundToCurrency } from '../../../common/utils/money.util';
import type { SplitPartInput } from '../../../contracts';
import { minorUnitsOf } from '../../../contracts/common/currency-minor-units';

/**
 * Divides a transaction's money across its parts.
 *
 * The requested amounts are rounded to the row currency's minor units (cents,
 * fils for KWD) and the LAST part absorbs the residual, so the parts sum to
 * `total` (and `foreignTotal`) exactly rather than drifting by the unit the
 * validation tolerance permits (#1139). The foreign amount is rounded to its own
 * currency's decimals when the row names it (`foreignScaleOf`).
 */
/**
 * Decimals a foreign amount keeps: its currency's own when the row names it, else what the stored
 * amounts already carry (two to four, the column's limit). A currency is never guessed.
 */
function foreignScaleOf(
  currency: string | null | undefined,
  ...stored: (number | null | undefined)[]
): number {
  if (currency) {
    return minorUnitsOf(currency);
  }
  const carried = stored.map(value => {
    const text = Number(value ?? 0).toFixed(4);
    return 4 - (text.length - text.replace(/0+$/, '').length);
  });
  return Math.min(4, Math.max(2, ...carried));
}

function roundForeign(value: number, scale: number): number {
  const unit = 10 ** scale;
  return roundHalfAwayFromZero(Number((value * unit).toPrecision(15))) / unit;
}

export function allocateParts(
  total: number,
  foreignTotal: number | null,
  parts: SplitPartInput[],
  currency: string,
  foreignCurrency: string | null = null,
): { amounts: number[]; foreignAmounts: (number | null)[] } {
  const amounts = parts.map(part => roundToCurrency(Number(part.amount), currency));
  const lastIndex = amounts.length - 1;
  amounts[lastIndex] = roundToCurrency(
    total - amounts.slice(0, lastIndex).reduce((sum, value) => sum + value, 0),
    currency,
  );

  const scale = foreignScaleOf(foreignCurrency, foreignTotal);
  const foreignAmounts: (number | null)[] = amounts.map(amount =>
    foreignTotal === null ? null : roundForeign((foreignTotal * amount) / total, scale),
  );
  if (foreignTotal !== null) {
    foreignAmounts[lastIndex] = roundForeign(
      foreignTotal -
        foreignAmounts.slice(0, lastIndex).reduce<number>((sum, value) => sum + (value ?? 0), 0),
      scale,
    );
  }

  return { amounts, foreignAmounts };
}

/**
 * The foreign amount of a merged split: the parts' sum at the foreign currency's decimals. Null
 * only when no part carries one; a group whose foreign amounts total 0 keeps the 0, as splitting
 * does.
 */
export function mergedForeignTotal(
  parts: { amountForeign?: number | string | null }[],
  currency: string | null | undefined,
): number | null {
  if (!parts.some(part => (part.amountForeign ?? null) !== null)) {
    return null;
  }
  const values = parts.map(part => Number(part.amountForeign ?? 0));
  const total = values.reduce((sum, value) => sum + value, 0);
  return roundForeign(total, foreignScaleOf(currency, ...values));
}
