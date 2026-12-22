import type { TaxReserveService } from '../tax/tax-reserve.service';
import type { ForecastRates } from './forecast-currency';

/**
 * What the tax office is owed is in the balance but not spendable. Only a reserve in the workspace
 * currency is subtracted. One that is unknown (a row with no rate) is noted, so the forecast is
 * unknown and safe-to-spend is not too generous.
 */
export async function reserveToHold(
  taxReserveService: TaxReserveService | undefined,
  rates: ForecastRates,
  { workspaceId, today, currency }: { workspaceId: string; today: Date; currency: string },
): Promise<number | null> {
  const reserve = taxReserveService ? await taxReserveService.getReserve(workspaceId, today) : null;
  if (!reserve || reserve.currency !== currency) return 0;
  if (reserve.total === null) {
    for (const code of reserve.missingRateCurrencies) rates.note(code);
  }
  return reserve.total;
}

interface PlannedGoal {
  targetDate: string | null;
  isReached: boolean;
  completedAt: Date | string | null;
  remaining: number | null;
  currency: string;
  account: { currency: string; unconvertedCurrencies?: readonly string[] } | null;
}

/**
 * The day a goal is still to be saved for by, or null. One whose progress is unknown for want of a
 * rate (`remaining` null) cannot be planned: its currency is noted, so the forecast is unknown
 * rather than too generous.
 */
export function goalTarget(
  rates: ForecastRates,
  goal: PlannedGoal,
  { today, currency }: { today: string; currency: string },
): string | null {
  // A goal marked done holds nothing back, even when spending it left it short.
  if (!goal.targetDate || goal.isReached || goal.completedAt) return null;
  const target = String(goal.targetDate).slice(0, 10);
  // Due today it is still asked for, as the goal's page does; past its date no sum a month makes it.
  if (target < today) return null;
  if (goal.remaining !== null) return target;
  const foreign = (codes: readonly string[]) => codes.filter(code => code !== currency);
  const rows = foreign(goal.account?.unconvertedCurrencies ?? []);
  const pair = foreign([goal.account?.currency ?? goal.currency, goal.currency]);
  for (const code of rows.length > 0 ? rows : pair) rates.note(code);
  return null;
}
