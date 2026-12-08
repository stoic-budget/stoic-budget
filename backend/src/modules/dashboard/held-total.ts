import { localDay } from '../../common/recurrence/date-only';
import { noteLeftOutRate } from '../../common/utils/currency.util';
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
  const counted = held.filter(row => !row.unrated && Math.abs(Number(row.balance)) > 1e-9);
  // An account with a row that had no rate on its day has no balance: its currency is left out.
  const unrated = held.filter(row => row.unrated).map(row => row.currency);
  // The page names it like any other currency left out.
  for (const currency of unrated) noteLeftOutRate(currency);
  const convert = await dayConverter(
    target,
    counted.map(row => ({ currency: row.currency, day: today })),
    workspaceId,
  );
  const total = roundToScale(
    counted.reduce((sum, row) => sum + convert(row.balance, row.currency, today), 0),
    target,
  );
  return { total, leftOut: [...new Set([...convert.missing, ...unrated])].sort() };
}
