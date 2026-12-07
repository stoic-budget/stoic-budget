import { localDay } from '../../common/recurrence/date-only';
import { roundToScale } from '../../common/utils/money.util';

type DayConverter = (amount: string, currency: string, day: string) => number;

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
  held: Array<{ currency: string; balance: string }>,
  target: string,
  workspaceId: string,
): Promise<number> {
  const today = localDay(new Date());
  const convert = await dayConverter(
    target,
    held.map(row => ({ currency: row.currency, day: today })),
    workspaceId,
  );
  return roundToScale(
    held.reduce((total, row) => total + convert(row.balance, row.currency, today), 0),
    target,
  );
}
