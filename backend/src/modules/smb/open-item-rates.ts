import { type Payable, PayableDirection } from '../../entities/payable.entity';
import { rateCurrencyCode } from '../exchange-rates/currency-alias';
import type { ExchangeRatesService, RateQuote } from '../exchange-rates/exchange-rates.service';
import { quoteOrNull } from '../exchange-rates/rate-lookup';
import type { OpenItem } from './reconciliation.util';

/** The rate used for each foreign currency (by its rate code), null when it has none. */
export type CurrencyQuotes = Map<string, RateQuote | null>;

/**
 * Open bills as reconciliation items, each converted into `currency`. Every foreign currency is
 * quoted once, for today in the workspace's zone; the quote is the latest rate on or before
 * today, which may be an older day's, so it is kept to say which rate and day the figures use.
 */
export async function openItemsWithQuotes(
  payables: Payable[],
  currency: string,
  rates: Pick<ExchangeRatesService, 'getRateQuote'>,
  workspaceId: string,
): Promise<{ items: OpenItem[]; quotes: CurrencyQuotes }> {
  const own = rateCurrencyCode(currency);
  const quotes: CurrencyQuotes = new Map();
  for (const payable of payables) {
    const code = rateCurrencyCode(payable.currency || currency);
    if (code === own || quotes.has(code)) continue;
    quotes.set(code, await quoteOrNull(rates, code, own, workspaceId));
  }
  const items = payables.map((payable): OpenItem => {
    // A partly paid bill is matched against what is left of it.
    const amount = Math.max(Number(payable.amount) - Number(payable.paidAmount ?? 0), 0);
    const code = rateCurrencyCode(payable.currency || currency);
    const quote = quotes.get(code);
    return {
      id: payable.id,
      direction: payable.direction === PayableDirection.RECEIVABLE ? 'receivable' : 'payable',
      vendor: payable.vendor,
      amount,
      currency: payable.currency,
      dueDate: payable.dueDate ? String(payable.dueDate).slice(0, 10) : null,
      createdAt: payable.createdAt.toISOString(),
      status: payable.status,
      amountInWorkspace: amount === 0 || code === own ? amount : quote ? amount * quote.rate : null,
    };
  });
  return { items, quotes };
}
