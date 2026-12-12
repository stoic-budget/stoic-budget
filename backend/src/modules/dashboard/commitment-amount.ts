import { noteLeftOutRate } from '../../common/utils/currency.util';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { convertOrNull } from '../exchange-rates/rate-lookup';

/**
 * A commitment at today's rate. One in a currency with no rate is left out (0) and its currency
 * noted, so the answer names it and the forecast built on it is unknown, never a face-value guess.
 */
export async function commitmentAmount(
  rates: Pick<ExchangeRatesService, 'getRateOrNull'>,
  amount: string | number | null | undefined,
  source: string | null | undefined,
  target: string,
  workspaceId: string,
): Promise<number> {
  const value = typeof amount === 'number' ? amount : Number.parseFloat(amount ?? '');
  if (!Number.isFinite(value) || value === 0) return 0;
  const converted = await convertOrNull(rates, value, source, target, workspaceId);
  if (converted !== null) return converted;
  noteLeftOutRate((source || target).toUpperCase());
  return 0;
}
