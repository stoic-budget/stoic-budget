import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { assertFound } from '../../common/utils/assert-found.util';
import {
  flowAmountSql,
  flowsSql,
  incomeSideSql,
} from '../../common/utils/counted-transactions.util';
import { roundToScale } from '../../common/utils/money.util';
import { clockDate } from '../../common/utils/workspace-clock.util';
import {
  type GoalPlanStatus,
  monthsBetweenKeys,
  type PayPeriodContext,
  shiftMonth,
} from '../../contracts';
import { amountScaleOf } from '../../contracts/common/currency-minor-units';
import { rated } from '../../contracts/money/rated';
import { Goal } from '../../entities';
import { Budget } from '../../entities/budget.entity';
import { Transaction } from '../../entities/transaction.entity';
import { Workspace } from '../../entities/workspace.entity';
import {
  computeMonthRange,
  normalizeLimitToMonth,
  overlapsWindow,
} from '../budgets/budget-period.util';
import {
  convertRows,
  DAY_SQL,
  type DayRow,
  loadDayConverter,
} from '../exchange-rates/day-converter';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { earliestMissing } from '../exchange-rates/missing-days';
import { PayPeriodService } from '../pay-period/pay-period.service';
import { dayAfterPeriod, dayKey, periodBefore, periodKeyAt } from '../pay-period/pay-period-dates';
import { goalMonthly, paidOf } from './goal-instalments';
import { GoalItemsService } from './goal-items.service';
import {
  accountGaps,
  buildRateMap,
  convertWith,
  normalizeCurrency,
  ratesMissing,
  smallestPayment,
  toDateOnly,
  toNumber,
} from './goal-money.util';
import { type GoalPlan, monthsToSave } from './goal-pace';
import { GoalProgressService } from './goal-progress.service';

/**
 * How many complete months of history the pace and the income average read
 * (the workspace's months, when it starts them on another day than the 1st).
 * Three is short enough to react to a change in circumstances and long enough
 * that one large month does not become the forecast.
 */
export const HISTORY_MONTHS = 3;

/** Below this share of free cash flow the plan is called tight rather than safe. */
const TIGHT_RATIO = 0.8;

export type { GoalPlanStatus };

/**
 * Whether a goal is reachable, and on what terms.
 *
 * The goals screen could already say how much was saved and how much was left,
 * which answers nothing about a multi-year plan. This answers the three
 * questions a long-horizon goal actually raises: how much per month the target
 * date demands, when the current pace really arrives, and whether the monthly
 * income left over after existing budgets can carry either number.
 *
 * Everything here is derived on read — nothing is stored — so the plan cannot
 * drift away from the contributions and budgets it summarises.
 */
@Injectable()
export class GoalPlanService {
  constructor(
    @InjectRepository(Goal)
    private readonly goalRepository: Repository<Goal>,
    @InjectRepository(Budget)
    private readonly budgetRepository: Repository<Budget>,
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    @InjectRepository(Workspace)
    private readonly workspaceRepository: Repository<Workspace>,
    private readonly goalItemsService: GoalItemsService,
    private readonly exchangeRatesService: ExchangeRatesService,
    private readonly progressService: GoalProgressService,
    @Optional() private readonly payPeriods?: PayPeriodService,
  ) {}

  async getPlan(goalId: string, workspaceId: string, at?: Date): Promise<GoalPlan> {
    const now = at ?? (await clockDate(this.workspaceRepository, workspaceId));
    const goal = await this.goalRepository.findOne({ where: { id: goalId, workspaceId } });
    assertFound(goal, 'Goal');

    const currency = await this.getWorkspaceCurrency(workspaceId);
    const goalCurrency = normalizeCurrency(goal.currency);
    const payPeriod = await this.payPeriods?.contextFor(workspaceId);
    const history = historyWindow(now, HISTORY_MONTHS, payPeriod);

    // Progress and pace both come from the followed account's balance when the
    // goal follows one, and from its contributions otherwise.
    const [progress, estimatedInGoalCurrency, budgets, incomeRows] = await Promise.all([
      this.progressService.progress(workspaceId, [goal]),
      this.goalItemsService.estimatedTotal(goalId, workspaceId, goalCurrency),
      this.budgetRepository.find({ where: { workspaceId } }),
      this.loadIncome(workspaceId, history),
    ]);
    const saved = progress.get(goal.id)?.amount ?? 0;
    const followed = progress.get(goal.id)?.account ?? null;

    const rates = await buildRateMap(
      this.exchangeRatesService,
      [goalCurrency, ...budgets.map(budget => budget.currency)],
      currency,
      workspaceId,
    );
    const fromGoal = (amount: number): number => convertWith(rates, amount, goalCurrency);

    const declared = fromGoal(toNumber(goal.targetAmount));
    const estimated = estimatedInGoalCurrency === null ? null : fromGoal(estimatedInGoalCurrency);
    const savedTotal = fromGoal(saved);
    const remaining = Math.max(declared - savedTotal, 0);

    const movedNow = await this.progressService.movedBetween(
      workspaceId,
      [goal],
      dayKey(periodBefore(payPeriod, now, 0).start),
      dayKey(dayAfterPeriod(payPeriod, now)),
    );
    const paid = fromGoal(paidOf(movedNow.get(goal.id), saved));
    const { monthsLeft, perMonth: requiredPerMonth } = goal.targetDate
      ? goalMonthly({ remaining, paid }, goal.targetDate, now, payPeriod, currency)
      : { monthsLeft: null, perMonth: null };

    // The goal cannot have been contributed to before it existed, so a young
    // goal is averaged over the complete months it has actually been around.
    // Dividing a two-week-old goal by three would report a third of its real
    // pace; zero observed months reports no pace at all rather than a fake one.
    // A followed account has its own history, which starts with the account.
    const since = progress.get(goal.id)?.since ?? goal.createdAt;
    const monthsSaved = monthsSinceStart(since, now, payPeriod);
    const monthsObserved = Math.min(HISTORY_MONTHS, monthsSaved);
    const moved = await this.progressService.movedBetween(
      workspaceId,
      [goal],
      toDateOnly(history.start),
      toDateOnly(periodBefore(payPeriod, now, 0).start),
    );
    const contributedInHistory = moved.get(goal.id) ?? 0;
    const perMonth =
      monthsObserved === 0
        ? 0
        : roundToScale(fromGoal(contributedInHistory) / monthsObserved, currency);

    const monthsNeeded = monthsToSave(remaining, perMonth, {
      target: declared,
      unit: fromGoal(smallestPayment(goalCurrency)),
      months: monthsSaved + 1,
      step: 10 ** -amountScaleOf(currency),
      converted: goalCurrency !== currency,
    });
    // The first of those months is this one, so N contributions land in month
    // N-1 from now — not N, which would push every forecast a month late.
    const forecastMonth =
      monthsNeeded === null
        ? null
        : shiftMonth(periodKeyAt(payPeriod, now), Math.max(monthsNeeded - 1, 0));
    const monthsLate =
      monthsNeeded === null || monthsLeft === null ? null : Math.max(monthsNeeded - monthsLeft, 0);

    const monthWindow = computeMonthRange(now, payPeriod);
    const committed = budgets
      .filter(budget => overlapsWindow(monthWindow, budget))
      .reduce(
        (sum, budget) =>
          sum +
          normalizeLimitToMonth(
            convertWith(rates, budget.limitAmount, budget.currency),
            budget.periodType,
          ),
        0,
      );
    // Income already received: each day at its own rate, as the dashboard counts it.
    const received = await loadDayConverter(
      this.exchangeRatesService,
      currency,
      incomeRows,
      workspaceId,
    );
    const income =
      incomeRows.reduce(
        (sum, row) => sum + convertRows(received, { ...row, amount: row.total }, currency),
        0,
      ) / HISTORY_MONTHS;
    const free = income - committed;
    // A currency left out anywhere (the goal's, a budget's, an income day) makes every figure unknown.
    const today = toDateOnly(now);
    const { known, unrated, missing } = rated(
      earliestMissing([
        ...ratesMissing(rates, [goalCurrency, ...budgets.map(budget => budget.currency)]).map(
          code => ({ currency: code, firstDay: today }),
        ),
        ...received.missingFrom,
        // A followed account in a currency with no rate to the goal's saves nothing we can tell.
        ...accountGaps(followed, today, goalCurrency, currency),
      ]),
    );

    // In the workspace currency's stored scale: fils for KWD, cents for EUR (#2157).
    const money = (value: number) => known(roundToScale(value, currency));
    return {
      goalId: goal.id,
      currency,
      target: {
        declared: money(declared),
        estimated: estimated === null ? null : money(estimated),
        unallocated: estimated === null ? null : money(declared - estimated),
      },
      saved: money(savedTotal),
      remaining: money(remaining),
      missing,
      targetDate: goal.targetDate,
      monthsLeft,
      requiredPerMonth: requiredPerMonth === null ? null : money(requiredPerMonth),
      pace: { perMonth: known(perMonth), monthsObserved },
      forecast: unrated ? { month: null, monthsLate: null } : { month: forecastMonth, monthsLate },
      capacity: {
        income: money(income),
        committed: money(committed),
        free: money(free),
      },
      gap: requiredPerMonth === null ? null : money(requiredPerMonth - free),
      status: unrated
        ? 'unknown'
        : resolveStatus(remaining, requiredPerMonth, free, goal.targetDate, today),
    };
  }

  /**
   * Income over the history window, by currency. Same filters the budgets page
   * uses for spending — no statement join, no status gate — so the two sides of
   * the capacity figure are drawn from the same population of rows.
   */
  private async loadIncome(
    workspaceId: string,
    window: { start: Date; end: Date },
  ): Promise<DayRow<'total' | 'count'>[]> {
    return (
      this.transactionRepository
        .createQueryBuilder('t')
        .select('t.currency', 'currency')
        .addSelect(DAY_SQL, 'day')
        // Rows sharing an amount are a bucket: each converts and rounds on its own, then they add.
        .addSelect(flowAmountSql('t'), 'total')
        .addSelect('COUNT(*)', 'count')
        .where('t.workspace_id = :workspaceId', { workspaceId })
        .andWhere(incomeSideSql('t'))
        .andWhere('t.transaction_date >= :start', { start: window.start })
        .andWhere('t.transaction_date <= :end', { end: window.end })
        .andWhere('t.is_duplicate = false')
        .andWhere('t.transfer_pair_id IS NULL')
        .andWhere(flowsSql('t'))
        .groupBy('t.currency')
        .addGroupBy(DAY_SQL)
        .addGroupBy(flowAmountSql('t'))
        .getRawMany<DayRow<'total' | 'count'>>()
    );
  }

  private async getWorkspaceCurrency(workspaceId: string): Promise<string> {
    const workspace = await this.workspaceRepository.findOne({
      where: { id: workspaceId },
      select: {
        currency: true,
      },
    });
    return normalizeCurrency(workspace?.currency);
  }
}

/**
 * A plan is only as good as the room left for it, so free cash flow decides the
 * verdict rather than the required amount alone: setting aside 300k a month is
 * comfortable on one income and impossible on another.
 */
function resolveStatus(
  remaining: number,
  requiredPerMonth: number | null,
  free: number,
  targetDate: string | null,
  today: string,
): GoalPlanStatus {
  if (remaining === 0) {
    return 'reached';
  }
  if (requiredPerMonth === null) {
    return 'no_deadline';
  }
  // The date is behind us: no amount a month can still make it (#1364).
  if (targetDate && targetDate < today) {
    return 'overdue';
  }
  if (free <= 0 || requiredPerMonth > free) {
    return 'not_feasible';
  }
  return requiredPerMonth > free * TIGHT_RATIO ? 'tight' : 'on_track';
}

/** The last `months` complete months, current month excluded. */
function historyWindow(
  now: Date,
  months: number,
  payPeriod?: PayPeriodContext,
): { start: Date; end: Date } {
  return {
    start: periodBefore(payPeriod, now, months).start,
    end: periodBefore(payPeriod, now, 1).end,
  };
}

/** Complete months of history the goal itself has, counting the current one. */
export function monthsSinceStart(createdAt: Date, now: Date, payPeriod?: PayPeriodContext): number {
  return monthsBetweenKeys(
    periodKeyAt(payPeriod, new Date(createdAt)),
    periodKeyAt(payPeriod, now),
  );
}
