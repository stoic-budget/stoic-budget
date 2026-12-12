import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { bookedCurrency } from './ledger-facts';

/** A wallet whose blank currency code reads as the workspace's own, as `bookedCurrency` reads a row's. */
export async function bookedWallet<T extends { currency: string }>(
  rates: Pick<ExchangeRatesService, 'workspaceCurrency'>,
  workspaceId: string,
  wallet: T,
): Promise<T> {
  return {
    ...wallet,
    currency: await bookedCurrency(rates, { workspaceId, currency: wallet.currency }),
  };
}
