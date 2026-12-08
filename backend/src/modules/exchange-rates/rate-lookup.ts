import type { ExchangeRatesService } from './exchange-rates.service';

/** The rate on a day (today's without one), or null when the pair has none: the one way other modules ask. */
export const rateOrNull = (
  rates: Pick<ExchangeRatesService, 'getRateOrNull'>,
  from: string,
  to: string,
  workspaceId: string,
  on?: string | Date,
): Promise<number | null> => rates.getRateOrNull(from, to, on, workspaceId);
