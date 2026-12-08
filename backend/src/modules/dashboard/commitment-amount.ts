import { noteLeftOutRate } from '../../common/utils/currency.util';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { rateOrNull } from '../exchange-rates/rate-lookup';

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
  const from = (source || target).toUpperCase();
  if (from === target) return value;
  const rate = await rateOrNull(rates, from, target, workspaceId);
  if (rate !== null) return value * rate;
  noteLeftOutRate(from);
  return 0;
}
