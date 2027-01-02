import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { assertFound } from '../../common/utils/assert-found.util';
import { flowsSql, incomeSideSql } from '../../common/utils/counted-transactions.util';
import { clockDate } from '../../common/utils/workspace-clock.util';
import { type PayPeriodContext, periodOf } from '../../contracts';
import { amountScaleOf } from '../../contracts/common/currency-minor-units';
import { Goal } from '../../entities';
import { Transaction } from '../../entities/transaction.entity';
import { DAY_SQL } from '../exchange-rates/day-converter';
import { PayPeriodService } from '../pay-period/pay-period.service';
import {
  dayAfterPeriod,
  dayKey,
  orCalendar,
  periodBefore,
  periodRangeAt,
} from '../pay-period/pay-period-dates';
import { smallestPayment, toNumber } from './goal-money.util';
import {
  type GoalPaceEvidence,
  type GoalPaceVerdict,
  type GoalPlan,
  goalPaceVerdict,
  type PaymentRounding,
} from './goal-pace';
import { GoalPlanService, HISTORY_MONTHS, monthsSinceStart } from './goal-plan.service';
import { GoalProgressService } from './goal-progress.service';

export interface GoalPaceAssessment {
  plan: GoalPlan;
  verdict: GoalPaceVerdict;
  /** Complete months the verdict rests on; the plan's own count includes the one the goal was made in. */
  fullMonths: number;
}

/**
 * Whether a goal makes its date, said only as far as the data supports it. The
 * figures are the plan card's own (`GoalPlanService`); this adds what a card
 * can leave to the reader and a notification cannot.
 */
@Injectable()
export class GoalPaceService {
  constructor(
    @InjectRepository(Goal)
    private readonly goalRepository: Repository<Goal>,
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    private readonly planService: GoalPlanService,
    private readonly progressService: GoalProgressService,
    @Optional() private readonly payPeriods?: PayPeriodService,
  ) {}

  async assess(goalId: string, workspaceId: string, at?: Date): Promise<GoalPaceAssessment> {
    const now = at ?? (await clockDate(this.goalRepository, workspaceId));
    const goal = await this.goalRepository.findOne({ where: { id: goalId, workspaceId } });
    assertFound(goal, 'Goal');
    const plan = await this.planService.getPlan(goalId, workspaceId, now);
    const payPeriod = await this.payPeriods?.contextFor(workspaceId);
    const target = plan.target.declared ?? 0;
    const rate = target / (toNumber(goal.targetAmount) || 1);
    const payment = {
      target,
      unit: rate * smallestPayment(goal.currency),
      step: 10 ** -amountScaleOf(plan.currency),
      converted: goal.currency !== plan.currency,
    };
    const evidence = await this.evidence(goal, now, payment, payPeriod);
    return {
      plan,
      verdict: goalPaceVerdict(plan, evidence, HISTORY_MONTHS),
      fullMonths: evidence.fullMonths,
    };
  }

  private async evidence(
    goal: Goal,
    now: Date,
    payment: Pick<PaymentRounding, 'target' | 'unit' | 'step' | 'converted'>,
    payPeriod?: PayPeriodContext,
  ): Promise<GoalPaceEvidence> {
    const { workspaceId } = goal;
    const thisMonth = dayKey(periodBefore(payPeriod, now, 0).start);
    const lastMonth = periodBefore(payPeriod, now, 1);
    const windowStart = dayKey(periodBefore(payPeriod, now, HISTORY_MONTHS).start);
    const [progress, movedNow, movedLast, days] = await Promise.all([
      this.progressService.progress(workspaceId, [goal]),
      this.progressService.movedBetween(
        workspaceId,
        [goal],
        thisMonth,
        dayKey(dayAfterPeriod(payPeriod, now)),
      ),
      this.progressService.movedBetween(workspaceId, [goal], dayKey(lastMonth.start), thisMonth),
      this.countedDays(workspaceId, windowStart, thisMonth),
    ]);

    const since = new Date(progress.get(goal.id)?.since ?? goal.createdAt);
    const months = monthsSinceStart(since, now, payPeriod);
    const startedMidMonth = dayKey(since) !== dayKey(periodRangeAt(payPeriod, since).start);
    const period = (day: string) => periodOf(orCalendar(payPeriod), day);

    return {
      incomeMonths: new Set(days.filter(row => row.income).map(row => period(row.day))).size,
      fullMonths: Math.min(HISTORY_MONTHS, months - (startedMidMonth ? 1 : 0)),
      movedThisMonth: movedNow.has(goal.id) ? (movedNow.get(goal.id) ?? null) : 0,
      hasRecentData: movedLast.has(goal.id) || days.some(row => period(row.day) === lastMonth.key),
      rounding: { ...payment, months: months + 1 },
    };
  }

  /** Days in [`from`, `before`) with a counted row, and whether any of it was income as the plan counts it. */
  private countedDays(
    workspaceId: string,
    from: string,
    before: string,
  ): Promise<Array<{ day: string; income: boolean }>> {
    return this.transactionRepository
      .createQueryBuilder('t')
      .select(DAY_SQL, 'day')
      .addSelect(`BOOL_OR(${incomeSideSql('t')})`, 'income')
      .where('t.workspace_id = :workspaceId', { workspaceId })
      .andWhere('t.transaction_date >= :from', { from })
      .andWhere('t.transaction_date < :before', { before })
      .andWhere('t.is_duplicate = false')
      .andWhere('t.transfer_pair_id IS NULL')
      .andWhere(flowsSql('t'))
      .groupBy(DAY_SQL)
      .getRawMany<{ day: string; income: boolean }>();
  }
}
