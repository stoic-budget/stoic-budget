import type { Repository } from 'typeorm';
import { parseDay } from '../../contracts/money/day';
import type { Transaction } from '../../entities/transaction.entity';
import { localMidnight } from '../pay-period/pay-period-dates';
import type { RateQuote, RateQuoteOptions } from './exchange-rates.service';

export interface CurrencyCoverage {
  currency: string;
  rate: number | null;
  rateDate: string | null;
  stale: boolean;
  rows: number;
  /** The earliest day of a row that no rate reaches: the day a hand-entered rate must cover. */
  firstMissingDay: string | null;
}

/**
 * Every currency the workspace's rows carry, with whether a rate to the
 * workspace currency exists. Totals that include a currency with none stay unknown.
 */
export async function currencyCoverage(
  transactionRepository: Repository<Transaction>,
  rates: {
    getRateQuote(
      from: string,
      to: string,
      date: Date,
      options: RateQuoteOptions,
    ): Promise<RateQuote | null>;
  },
  input: {
    workspaceId: string;
    target: string;
    sinceDays: number;
    /** The workspace's own day, `YYYY-MM-DD`. */
    today: string;
    normalize: (code: string) => string;
  },
): Promise<CurrencyCoverage[]> {
  const { workspaceId, target, sinceDays, normalize, today } = input;
  const since = localMidnight(today);
  since.setDate(since.getDate() - sinceDays);
  const rows = await transactionRepository
    .createQueryBuilder('t')
    .select('UPPER(t.currency)', 'currency')
    .addSelect('COUNT(*) FILTER (WHERE t.transactionDate >= :since)', 'rows')
    // Over all time: figures reach further back than the rows counted here.
    .addSelect(`to_char(MIN(t.transactionDate), 'YYYY-MM-DD')`, 'firstDay')
    .setParameter('since', since)
    .where('t.workspaceId = :workspaceId', { workspaceId })
    .andWhere('t.currency IS NOT NULL')
    .groupBy('UPPER(t.currency)')
    .getRawMany<{ currency: string; rows: string; firstDay: string }>();
  const result: CurrencyCoverage[] = [];
  for (const row of rows) {
    const currency = normalize(row.currency);
    if (currency === target) {
      continue;
    }
    const quoteOn = (day: string) =>
      rates.getRateQuote(currency, target, parseDay(day), { workspaceId });
    const quote = await quoteOn(today);
    // A rate reaches every later day, so the first row's day is the only one to ask about.
    const firstMissingDay = (await quoteOn(row.firstDay)) ? null : row.firstDay;
    if (Number(row.rows) === 0 && firstMissingDay === null) continue;
    result.push({
      currency,
      rate: quote?.rate ?? null,
      rateDate: quote?.rateDate ?? null,
      stale: quote?.stale ?? false,
      rows: Number(row.rows),
      firstMissingDay,
    });
  }
  return result.sort(
    (a, b) => Number(a.rate !== null) - Number(b.rate !== null) || b.rows - a.rows,
  );
}
