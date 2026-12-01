import type { SplitPartInput } from '../../../contracts';

const round2 = (value: number): number => Math.round(value * 100) / 100;

/**
 * Divides a transaction's money across its parts.
 *
 * The requested amounts are rounded to cents and the LAST part absorbs the
 * residual, so the parts sum to `total` (and `foreignTotal`) exactly rather than
 * drifting by the cent the validation tolerance permits.
 */
export function allocateParts(
  total: number,
  foreignTotal: number | null,
  parts: SplitPartInput[],
): { amounts: number[]; foreignAmounts: (number | null)[] } {
  const amounts = parts.map(part => round2(Number(part.amount)));
  const lastIndex = amounts.length - 1;
  amounts[lastIndex] = round2(
    total - amounts.slice(0, lastIndex).reduce((sum, value) => sum + value, 0),
  );

  const foreignAmounts: (number | null)[] = amounts.map(amount =>
    foreignTotal === null ? null : round2((foreignTotal * amount) / total),
  );
  if (foreignTotal !== null) {
    foreignAmounts[lastIndex] = round2(
      foreignTotal -
        foreignAmounts.slice(0, lastIndex).reduce<number>((sum, value) => sum + (value ?? 0), 0),
    );
  }

  return { amounts, foreignAmounts };
}
