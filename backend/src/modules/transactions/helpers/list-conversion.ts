import { currencyOrOwn } from '../../../common/utils/currency.util';
import type { Transaction } from '../../../entities/transaction.entity';
import type { ExchangeRatesService } from '../../exchange-rates/exchange-rates.service';

export type TransactionWithConversion = Transaction & {
  convertedAmount?: number;
  conversionRate?: number;
  convertedCurrency?: string;
};

/**
 * A page of rows, each with its amount in `convertTo` at its own day's rate.
 * A row whose currency has no rate keeps its own amount and currency, never 1:1 (#787).
 */
export async function withConversions(
  exchangeRates: ExchangeRatesService,
  rows: Transaction[],
  convertTo: string,
  workspaceId: string,
): Promise<TransactionWithConversion[]> {
  // A row with no currency is in the workspace's, not the display currency asked for.
  const targetCurrency = convertTo.toUpperCase();
  const workspaceCurrency = (await exchangeRates.workspaceCurrency(workspaceId)) ?? targetCurrency;
  const items = rows.map(tx => ({
    amount: Number(tx.amount) || Number(tx.debit) || Number(tx.credit) || 0,
    currency: currencyOrOwn(tx.currency, workspaceCurrency),
    date: tx.transactionDate,
  }));
  const conversions = await exchangeRates.bulkConvert(items, targetCurrency, workspaceId); // not money: the shared batch converter of the exchange rates
  return rows.map((tx, i) => {
    const { converted, rate } = conversions[i];
    const conversion =
      converted === null
        ? {}
        : { convertedAmount: converted, conversionRate: rate, convertedCurrency: targetCurrency };
    return Object.assign(Object.create(Object.getPrototypeOf(tx)), tx, conversion);
  });
}
