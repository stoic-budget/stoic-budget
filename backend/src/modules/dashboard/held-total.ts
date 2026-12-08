import { localDay } from '../../common/recurrence/date-only';
import { roundToScale } from '../../common/utils/money.util';

type DayConverter = ((amount: string, currency: string, day: string) => number) & {
  missing: string[];
};

/**
 * What is held, per currency, at today's rate in `target`, rounded once. A currency without a rate
 * is left out and named by the converter, as the net worth page does, not counted at face value.
 */
export async function convertHeld(
  dayConverter: (
    target: string,
    rows: Array<{ currency: string; day: string }>,
    workspaceId: string,
  ) => Promise<DayConverter>,
  held: Array<{ currency: string; balance: string; unrated?: boolean }>,
  target: string,
  workspaceId: string,
): Promise<{ total: number; leftOut: string[] }> {
  const today = localDay(new Date());
  // A balance that nets to float noise is nothing held: it needs no rate and is never "left out".
  held = held.filter(row => row.unrated || Math.abs(Number(row.balance)) > 1e-9);
  const convert = await dayConverter(
    target,
    held.map(row => ({ currency: row.currency, day: today })),
    workspaceId,
  );
  const total = roundToScale(
    held.reduce(
      (sum, row) =>
        sum + convert(row.unrated ? '1' : row.balance, row.currency, today) * (row.unrated ? 0 : 1),
      0,
    ),
    target,
  );
  return { total, leftOut: [...convert.missing] };
}
