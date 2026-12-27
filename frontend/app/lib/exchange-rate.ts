import { apiQueryDecoded } from '@/app/lib/query-fn-schema';

/**
 * Fetches a currency conversion rate from the server, or null when it has none.
 * There is no public fallback: the page's CSP blocks third-party rate mirrors,
 * and a missing rate is shown as missing, not guessed (#646).
 */
export const fetchExchangeRate = async (
  from: string,
  to: string,
  /** The day of the rate; today's when left out. */
  date?: string,
): Promise<number | null> => {
  try {
    const quote = await apiQueryDecoded({
      url: '/exchange-rates',
      params: { from, to, date },
      contract: 'ExchangeRateQuote',
    });
    // The server answers a missing rate as `rate: null, missing: true`.
    return quote.missing || quote.rate === null || !Number.isFinite(quote.rate) ? null : quote.rate;
  } catch {
    return null;
  }
};
