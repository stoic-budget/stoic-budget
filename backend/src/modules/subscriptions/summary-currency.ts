import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';

/**
 * Converts the summary's amounts to the workspace currency at today's rate
 * and notes each currency that had none: a total that added one is null
 * (`known`), and the page names the currencies so a rate can be added.
 */
export function summaryConverter(
  rates: ExchangeRatesService,
  workspaceCurrency: string | undefined,
  workspaceId: string,
) {
  const missing = new Set<string>();
  const convert = async (amount: number, currency: string): Promise<number> => {
    if (!(amount && workspaceCurrency) || currency.toUpperCase() === workspaceCurrency)
      return amount;
    const rate = await rates.getRateOrNull(currency, workspaceCurrency, new Date(), workspaceId);
    if (rate !== null) return amount * rate;
    missing.add(currency.toUpperCase());
    return amount;
  };
  /** A figure that added a currency without a rate is not a figure: null, never a face-value sum. */
  const known = <T>(value: T): T | null => (missing.size > 0 ? null : value);
  /** The currencies without a rate, or nothing when every one had one. */
  const missingRates = (): { missingRates?: string[] } =>
    missing.size > 0 ? { missingRates: [...missing].sort() } : {};
  /** This currency had no rate (valid after `convert` ran for it). */
  const isMissing = (currency: string): boolean => missing.has(currency.toUpperCase());
  return { convert, missingRates, known, isMissing };
}
