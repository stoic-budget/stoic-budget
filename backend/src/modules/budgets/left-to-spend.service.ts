import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { convertedBucket, roundToScale } from '../../common/utils/money.util';
import { clockDate } from '../../common/utils/workspace-clock.util';
import type { LeftToSpend } from '../../contracts';
import { rated } from '../../contracts/money/rated';
import { Budget, BudgetRolloverMode } from '../../entities/budget.entity';
import { Category } from '../../entities/category.entity';
import { Transaction } from '../../entities/transaction.entity';
import { CurrencyConverter, normalizeCurrencyCode } from '../exchange-rates/currency-converter';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { PayPeriodService } from '../pay-period/pay-period.service';
import { WorkspaceCurrencyService } from '../workspaces/workspace-currency.service';
import { type HistoryRequest, measurePeriods } from './budget-history';
import { limitAt } from './budget-limit-history';
import {
  computePeriodRange,
  localDay,
  parseDateOnly,
  previousPeriods,
  ROLLOVER_MAX_PERIODS,
  resolveMonth,
} from './budget-period.util';
import { BudgetsService } from './budgets.service';
import {
  countedBudgets,
  type DailyPlan,
  type DaySpan,
  daysIn,
  intersect,
  isUnder,
  plannedOverDays,
} from './left-to-spend.util';
import { spendingRows } from './spending-rows';

/** A counted budget with the days of the month it governs. */
interface Governing {
  budget: Budget;
  days: DaySpan;
}

/**
 * What the budgets still allow in a month, over every budget whatever its
 * period, in the workspace's currency (#658, #1395). Each budget's periods
 * spread their money over their days; the month adds up its days, each planned once (see
 * `plannedOverDays`); each row of the month is spent once, however many
 * budgets cover it.
 */
@Injectable()
export class LeftToSpendService {
  constructor(
    @InjectRepository(Budget) private readonly budgetRepository: Repository<Budget>,
    @InjectRepository(Category) private readonly categoryRepository: Repository<Category>,
    @InjectRepository(Transaction) private readonly transactionRepository: Repository<Transaction>,
    private readonly budgets: BudgetsService,
    private readonly workspaceCurrency: WorkspaceCurrencyService,
    @Optional() private readonly payPeriods?: PayPeriodService,
    @Optional() private readonly exchangeRates?: ExchangeRatesService,
  ) {}

  async forMonth(workspaceId: string, month?: string, at?: Date): Promise<LeftToSpend> {
    const now = at ?? (await clockDate(this.budgetRepository, workspaceId));
    const payPeriod = await this.payPeriods?.contextFor(workspaceId);
    const { key, window } = resolveMonth(month, now, payPeriod);
    const monthDays = { from: localDay(window.start), to: localDay(window.end) };
    const [all, categories] = await Promise.all([
      this.budgetRepository.find({ where: { workspaceId }, relations: { goal: true } }),
      this.categoryRepository.find({
        where: { workspaceId },
        select: { id: true, parentId: true },
      }),
    ]);
    const parentOf = new Map(categories.map(category => [category.id, category.parentId ?? null]));
    const live = all
      // A budget kept for a goal that was archived plans nothing, as in Budget vs Actual.
      .filter(budget => !(budget.goalId && !budget.goal))
      .map(budget => ({
        budget,
        days: intersect(monthDays, { from: budget.startsOn, to: budget.endsOn }),
        id: budget.id,
        categoryId: budget.categoryId,
        goalId: budget.goalId,
        createdAt: budget.createdAt,
      }))
      .filter(
        (entry): entry is Governing & Pick<Budget, 'id' | 'categoryId' | 'goalId' | 'createdAt'> =>
          Boolean(entry.days),
      );
    const counted = countedBudgets(live);
    // The workspace's currency, as the rest of the dashboard: the tile shows "Spent" in it beside.
    const currency = await this.workspaceCurrency.resolve(workspaceId);
    const answer = {
      month: key,
      currency,
      budgeted: counted.length > 0,
      periodEnd: monthDays.to,
    };
    if (!answer.budgeted) {
      return { ...answer, allowed: 0, spent: 0, left: 0, unconverted: [] };
    }

    const unconverted = new Set<string>();
    // Limits convert at the last day of each period they plan: a handful of days, each asked once.
    const rates = new Map<string, Promise<number | null>>();
    const convert = async (amount: number, from: string, day: string) => {
      const key = `${from}:${day}`;
      if (!rates.has(key)) {
        rates.set(key, this.budgets.rateOrNull(from, currency, parseDateOnly(day), workspaceId));
      }
      const rate = await rates.get(key);
      if (rate === null || rate === undefined) unconverted.add(from.toUpperCase());
      return rate == null ? 0 : amount * rate;
    };
    const carried = await this.rolloverMoney(
      workspaceId,
      counted,
      categories,
      parentOf,
      monthDays,
      unconverted,
    );
    const plans: DailyPlan[] = [];
    for (const entry of counted) {
      plans.push(await this.dailyPlan(entry, monthDays, carried, convert));
    }
    const allowed = plannedOverDays(plans, monthDays, parentOf);
    const spent = Math.max(
      0,
      await this.spentInMonth(
        workspaceId,
        counted,
        categories,
        parentOf,
        window,
        currency,
        unconverted,
      ),
    );
    // A currency left out of the limits or the spending makes all three unknown: a smaller
    // `spent` would read as room, a smaller `allowed` as a deficit.
    const { known } = rated(
      [...unconverted].map(currency => ({ currency, firstDay: monthDays.from })),
    );
    return {
      ...answer,
      allowed: known(roundToScale(allowed)),
      spent: known(roundToScale(spent)),
      left: known(roundToScale(allowed - spent)),
      unconverted: [...unconverted].sort(),
    };
  }

  /**
   * The budget's money per day over the days of the month it governs: each of
   * its periods spreads its money over the days of it the budget governs, so a
   * monthly budget gives its limit to its month, the whole of it when it starts
   * on the 20th (as its card does), and a yearly one 1/365 of it a day. With rollover,
   * what the carry brings into the month's first period counts in full on its
   * first day (a weekly budget's October leftover is November's whole, not
   * the share of the week that spans the 1st). Converted at the last day of
   * the period it governs in the month.
   */
  private async dailyPlan(
    { budget, days }: Governing,
    month: DaySpan,
    carried: ReadonlyMap<string, number>,
    convert: (amount: number, from: string, day: string) => Promise<number>,
  ): Promise<DailyPlan> {
    const spans: DailyPlan['spans'] = [];
    let range = await this.budgets.periodRange(budget, parseDateOnly(month.from));
    while (localDay(range.start) <= month.to) {
      const period = { from: localDay(range.start), to: localDay(range.end) };
      const inMonth = intersect(period, month);
      const part = inMonth ? intersect(inMonth, days) : null;
      if (part) {
        const limit = limitAt(budget, range.end);
        const governed = intersect(period, { from: budget.startsOn, to: budget.endsOn });
        const perDay = (await convert(limit, budget.currency, part.to)) / daysIn(governed);
        // Money carried in and still unspent when the month starts counts in full,
        // once, with the month's first period, whatever day of the week it is.
        const settled = spans.length === 0 ? carried.get(`${budget.id}:${period.from}`) : undefined;
        const carryIn =
          settled === undefined ? 0 : await convert(settled - limit, budget.currency, part.to);
        spans.push({ ...part, perDay, carryIn });
      }
      const next = range.end;
      range = await this.budgets.periodRange(
        budget,
        new Date(next.getFullYear(), next.getMonth(), next.getDate() + 1),
      );
    }
    return { categoryId: budget.categoryId, spans };
  }

  /**
   * What each rollover budget's periods in the month have once the carry is
   * settled, keyed `budgetId:periodStart`: all of them measured together, from
   * each budget's start (one spending query, one rate curve per currency).
   */
  private async rolloverMoney(
    workspaceId: string,
    counted: Governing[],
    categories: Array<Pick<Category, 'id'>>,
    parentOf: ReadonlyMap<string, string | null>,
    month: DaySpan,
    unconverted: Set<string>,
  ): Promise<Map<string, number>> {
    const payPeriod = await this.payPeriods?.contextFor(workspaceId);
    const requests: HistoryRequest[] = counted
      .map(({ budget }) => budget)
      .filter(budget => budget.rolloverMode && budget.rolloverMode !== BudgetRolloverMode.NONE)
      .map(budget => {
        const last = computePeriodRange(budget.periodType, parseDateOnly(month.to), payPeriod);
        const began = budget.startsOn
          ? parseDateOnly(budget.startsOn)
          : budget.createdAt
            ? new Date(budget.createdAt)
            : parseDateOnly(month.from);
        const after = new Date(last.end.getFullYear(), last.end.getMonth(), last.end.getDate() + 1);
        return {
          budget,
          family: categories
            .map(category => category.id)
            .filter(id => isUnder(id, budget.categoryId, parentOf)),
          periods: previousPeriods(budget, after, began, ROLLOVER_MAX_PERIODS, payPeriod),
        };
      });
    const figures = await measurePeriods(
      { transactions: this.transactionRepository, exchangeRates: this.exchangeRates },
      workspaceId,
      requests,
    );
    const money = new Map<string, number>();
    for (const { budget } of requests) {
      for (const figure of figures.get(budget.id) ?? []) {
        const start = computePeriodRange(budget.periodType, figure.start, payPeriod).start;
        // What the carry brings in is unknown past a period with an unrated row: say which currencies.
        if (figure.available === null) {
          for (const currency of figure.missing) unconverted.add(currency);
          continue;
        }
        money.set(`${budget.id}:${localDay(start)}`, figure.available);
      }
    }
    return money;
  }

  /**
   * The month's spending in the counted budgets' categories, each row once, at
   * its day's rate (one rate curve per currency). A row with no rate is named
   * in `unconverted`, never counted one to one.
   */
  private async spentInMonth(
    workspaceId: string,
    counted: Governing[],
    categories: Array<Pick<Category, 'id'>>,
    parentOf: ReadonlyMap<string, string | null>,
    window: { start: Date; end: Date },
    currency: string,
    unconverted: Set<string>,
  ): Promise<number> {
    const coveredBy = (categoryId: string, day: string) =>
      counted.find(
        ({ budget, days }) =>
          day >= days.from && day <= days.to && isUnder(categoryId, budget.categoryId, parentOf),
      );
    const ids = categories
      .map(category => category.id)
      .filter(id => counted.some(({ budget }) => isUnder(id, budget.categoryId, parentOf)));
    if (ids.length === 0) return 0;
    const rows = await spendingRows(
      this.transactionRepository,
      workspaceId,
      ids,
      window.start,
      window.end,
      true,
    );
    const covered = rows
      .map(row => {
        const day = localDay(parseDateOnly(row.date));
        const cover = coveredBy(row.categoryId ?? '', day);
        const from = normalizeCurrencyCode(row.currency || cover?.budget.currency);
        return cover
          ? { day, from, each: Number.parseFloat(row.each), count: Number.parseFloat(row.count) }
          : null;
      })
      .filter(row => row !== null);
    const foreign = [...new Set(covered.map(row => row.from))].filter(from => from !== currency);
    const converter =
      foreign.length > 0 && this.exchangeRates
        ? await CurrencyConverter.loadRange(
            this.exchangeRates,
            currency,
            foreign,
            [...new Set(covered.map(row => row.day))].sort(),
            workspaceId,
          )
        : null;
    let spent = 0;
    for (const row of covered) {
      if (row.from === currency) {
        spent += convertedBucket(row.each, row.count, currency);
      } else if (converter) {
        spent += convertedBucket(
          converter.convert(row.each, row.from, row.day),
          row.count,
          currency,
        );
      }
    }
    for (const from of converter?.missing ?? (this.exchangeRates ? [] : foreign)) {
      unconverted.add(from);
    }
    return spent;
  }
}
