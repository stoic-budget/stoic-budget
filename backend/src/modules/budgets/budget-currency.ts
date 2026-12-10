import { convertedBucket } from '../../common/utils/money.util';
import type { Budget } from '../../entities/budget.entity';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { foreignTarget, rateOrNull } from '../exchange-rates/rate-lookup';
import type { SpendingRow } from './spending-rows';

/**
 * Each row's amount in the budget's currency (`value`), or null when no rate exists for its day.
 * Rows in another currency are converted at the rate of their own day; a row with no rate is left
 * out and reported, never counted one to one (500 UAH is not 500 USD). A row with no currency is
 * taken to be in the budget's.
 */
export async function inBudgetCurrency(
  exchangeRatesService: ExchangeRatesService | undefined,
  budget: Budget,
  rows: SpendingRow[],
): Promise<
  Array<{
    date: string | Date;
    currency: string;
    amount: number;
    value: number | null;
    /** The budget's currency, on an unrated row, when it is not the workspace's. */
    to?: string;
  }>
> {
  const target = budget.currency.toUpperCase();
  const to = exchangeRatesService
    ? await foreignTarget(exchangeRatesService, target, budget.workspaceId)
    : undefined;
  // One lookup per currency and day, however many rows share them.
  const lookups = new Map<string, Promise<number | null>>();
  const rateOn = (currency: string, date: string | Date) => {
    const key = `${currency}@${date instanceof Date ? date.toISOString() : date}`;
    if (!lookups.has(key)) {
      lookups.set(
        key,
        exchangeRatesService
          ? rateOrNull(exchangeRatesService, currency, target, budget.workspaceId, date).catch(
              () => null,
            )
          : Promise.resolve(null),
      );
    }
    return lookups.get(key) as Promise<number | null>;
  };
  return Promise.all(
    rows.map(async row => {
      const amount = Number.parseFloat(row.amount);
      const currency = (row.currency || target).toUpperCase();
      const each = Number.parseFloat(row.each);
      const count = Number.parseFloat(row.count);
      if (currency === target) {
        return { date: row.date, currency, amount, value: convertedBucket(each, count, target) };
      }
      const rate = await rateOn(currency, row.date);
      return {
        date: row.date,
        currency,
        amount,
        value: rate === null ? null : convertedBucket(each * rate, count, target),
        ...(rate === null && to ? { to } : {}),
      };
    }),
  );
}
