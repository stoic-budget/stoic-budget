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
): Promise<number> {
  const reserve = taxReserveService ? await taxReserveService.getReserve(workspaceId, today) : null;
  if (!reserve || reserve.currency !== currency) return 0;
  if (reserve.total === null) {
    for (const code of reserve.missingRateCurrencies) rates.note(code);
  }
  return reserve.total ?? 0;
}
