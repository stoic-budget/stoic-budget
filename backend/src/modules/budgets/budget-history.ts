import type { Repository } from 'typeorm';
import { convertedBucket, roundToScale } from '../../common/utils/money.util';
import { type Budget, BudgetRolloverMode } from '../../entities/budget.entity';
import type { Transaction } from '../../entities/transaction.entity';
import { CurrencyConverter, normalizeCurrencyCode } from '../exchange-rates/currency-converter';
import { wasLeftOut } from '../exchange-rates/day-converter';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { pastPeriods } from './budget-limit-history';
import { localDay, parseDateOnly } from './budget-period.util';
import { carryAfter, percentOf, resolveAvailable } from './budget-rollover.util';
import { spendingRows } from './spending-rows';

/** One period of a budget as the budgets page measures it. */
export interface PeriodFigure {
  start: Date;
  end: Date;
  /** Null when a row in it has no rate. */
  spent: number | null;
  limit: number;
  /** What it had once the carry of the periods before it is settled; null when an earlier period was unrated. */
  available: number | null;
  percentUsed: number | null;
  /** Currencies the converter had no rate for: why `spent` or `available` is null. */
  missing: string[];
}

/** A budget, the categories it covers, and its periods to measure, oldest first, not overlapping. */
export interface HistoryRequest {
  budget: Budget;
  family: string[];
  periods: Array<{ start: Date; end: Date }>;
}

/**
 * Many budgets' periods measured at once: one spending query over all of
 * them and one rate curve per currency, instead of a query (and a rate
 * lookup per row) for every period. Each period's spending is its rows at
 * their day's rate, at least zero; with rollover, what it had walks the carry
 * from the first period given, so pass a rollover budget's periods from its
 * start. A row with no rate is left out, as the budgets page leaves it out.
 */
export async function measurePeriods(
  deps: { transactions: Repository<Transaction>; exchangeRates?: ExchangeRatesService },
  workspaceId: string,
  requests: HistoryRequest[],
): Promise<Map<string, PeriodFigure[]>> {
  const figures = new Map<string, PeriodFigure[]>();
  const wanted = requests.filter(request => request.periods.length > 0);
  if (wanted.length === 0) return figures;
  const starts = wanted.map(request => request.periods[0].start.getTime());
  const ends = wanted.map(request => request.periods[request.periods.length - 1].end.getTime());
  const categoryIds = [...new Set(wanted.flatMap(request => request.family))];
  const rows = await spendingRows(
    deps.transactions,
    workspaceId,
    categoryIds,
    new Date(Math.min(...starts)),
    new Date(Math.max(...ends)),
    true,
  );
  const days = [...new Set(rows.map(row => localDay(parseDateOnly(row.date))))].sort();
  const currencies = [...new Set(rows.map(row => normalizeCurrencyCode(row.currency)))].filter(
    Boolean,
  );
  const converters = new Map<string, CurrencyConverter | null>();
  for (const target of new Set(
    wanted.map(request => normalizeCurrencyCode(request.budget.currency)),
  )) {
    converters.set(
      target,
      deps.exchangeRates
        ? await CurrencyConverter.loadRange(
            deps.exchangeRates,
            target,
            currencies,
            days,
            workspaceId,
          )
        : null,
    );
  }

  for (const { budget, family, periods } of wanted) {
    const target = normalizeCurrencyCode(budget.currency);
    const converter = converters.get(target) ?? null;
    const covered = new Set(family);
    const values = rows
      .filter(row => covered.has(row.categoryId ?? ''))
      .map(row => {
        const each = Number.parseFloat(row.each);
        const count = Number.parseFloat(row.count);
        const currency = normalizeCurrencyCode(row.currency) || target;
        const day = localDay(parseDateOnly(row.date));
        if (currency === target) return { date: day, value: convertedBucket(each, count, target) };
        if (!converter) return { date: day, value: null };
        const converted = converter.convert(each, currency, day);
        // A row the converter left out is a gap, not a zero: the period it falls in is unknown.
        if (wasLeftOut(converter, { amount: each, currency }, converted)) {
          return { date: day, value: null };
        }
        return { date: day, value: convertedBucket(converted, count, target) };
      });
    const mode = budget.rolloverMode ?? BudgetRolloverMode.NONE;
    let carried: number | null = 0;
    figures.set(
      budget.id,
      pastPeriods(budget, periods, values).map((period, index) => {
        const available =
          carried === null
            ? null
            : resolveAvailable(period.limit, mode, [], carried, target).availableAmount;
        if (mode !== BudgetRolloverMode.NONE) {
          carried = carried === null || period.unrated ? null : carryAfter(mode, carried, period);
        }
        const spent = period.unrated ? null : roundToScale(period.spent, target);
        return {
          start: periods[index].start,
          end: period.end,
          spent,
          limit: period.limit,
          available,
          percentUsed: percentOf(spent, available),
          missing: [...(converter?.missing ?? [])],
        };
      }),
    );
  }
  return figures;
}
