import { roundToCurrency } from '../../../common/utils/money.util';
import type { SplitPartInput } from '../../../contracts';

/**
 * Divides a transaction's money across its parts.
 *
 * The requested amounts are rounded to the row currency's minor units (cents,
 * fils for KWD) and the LAST part absorbs the residual, so the parts sum to
 * `total` (and `foreignTotal`) exactly rather than drifting by the unit the
 * validation tolerance permits (#1139). The foreign amount, whose currency the
 * row does not name, stays in cents.
 */
export function allocateParts(
  total: number,
  foreignTotal: number | null,
  parts: SplitPartInput[],
  currency: string,
): { amounts: number[]; foreignAmounts: (number | null)[] } {
  const amounts = parts.map(part => roundToCurrency(Number(part.amount), currency));
  const lastIndex = amounts.length - 1;
  amounts[lastIndex] = roundToCurrency(
    total - amounts.slice(0, lastIndex).reduce((sum, value) => sum + value, 0),
    currency,
  );

  const foreignAmounts: (number | null)[] = amounts.map(amount =>
    foreignTotal === null ? null : roundToCurrency((foreignTotal * amount) / total, null),
  );
  if (foreignTotal !== null) {
    foreignAmounts[lastIndex] = roundToCurrency(
      foreignTotal -
        foreignAmounts.slice(0, lastIndex).reduce<number>((sum, value) => sum + (value ?? 0), 0),
      null,
    );
  }

  return { amounts, foreignAmounts };
}
