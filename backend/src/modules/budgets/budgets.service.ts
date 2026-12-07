import { ConflictException, Injectable, Logger, Optional } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, MoreThanOrEqual, type Repository } from 'typeorm';
import { toEnum } from '../../common/effect/to-enum';
import { appError } from '../../common/errors/app-error';
import { addMonthsClamped } from '../../common/recurrence/date-only';
import { assertFound } from '../../common/utils/assert-found.util';
import { convertedBucket, roundToScale } from '../../common/utils/money.util';
import { STANDARD_WORKSPACE } from '../../common/workspaces/version-workspaces';
import type { BudgetImpactQuery, CreateBudgetBody, UpdateBudgetBody } from '../../contracts';
import type { MissingRate } from '../../contracts/money/rated';
import { ActorType, AuditAction, EntityType } from '../../entities/audit-event.entity';
import { Budget, BudgetPeriodType, BudgetRolloverMode } from '../../entities/budget.entity';
import { Category } from '../../entities/category.entity';
import { Goal } from '../../entities/goal.entity';
import { Subscription, SubscriptionStatus } from '../../entities/subscription.entity';
import { SubscriptionCharge } from '../../entities/subscription-charge.entity';
import { Transaction } from '../../entities/transaction.entity';
import { Wallet } from '../../entities/wallet.entity';
import { AuditService } from '../audit/audit.service';
import type { CreateAuditEventDto } from '../audit/interfaces/audit-event.interface';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PayPeriodService } from '../pay-period/pay-period.service';
import { countChargesBetween, paidAheadDays } from '../subscriptions/charge-calendar.util';
import { walletLedgers } from '../wallets/wallet-ledger';
import { WorkspaceCurrencyService } from '../workspaces/workspace-currency.service';
import { alertCurrentPeriod, alertPastPeriods, type MeasuredPeriod } from './budget-alerts';
import { limitAt, limitHistoryAfter, pastPeriods } from './budget-limit-history';
import { mergeMissing, missingFromRows } from './budget-missing';
import {
  assertWindowOrdered,
  clampToWindow,
  computePeriodRange,
  localDay,
  overlapsWindow,
  parseDateOnly,
  previousPeriods,
  ROLLOVER_MAX_PERIODS,
} from './budget-period.util';
import { type PeriodPosition, periodPosition } from './budget-period-position.util';
import { type PastPeriod, percentOf, resolveAvailable } from './budget-rollover.util';
import { alertForPostedRows } from './posted-rows-alerts';
import { type SpendingRow, spendingRows } from './spending-rows';

export interface BudgetWithSpending extends Budget, PeriodPosition {
  /** Null while a row in the period has no rate: see `missing`. Never the smaller sum. */
  spentAmount: number | null;
  percentUsed: number | null;
  /** What the period has to spend once rollover is settled; equals the limit without rollover. Null when a settled period had an unrated row. */
  availableAmount: number | null;
  /** availableAmount minus the limit: positive = leftover carried in, negative = overspend carried in. */
  carriedAmount: number | null;
  /** Currencies with no rate, each with the earliest day a manual rate must cover. */
  missing: MissingRate[];
  /** Spending in currencies with no rate to the budget's, left out of spentAmount. */
  unconvertedSpending: UnconvertedSpending[];
  /**
   * The category's spending earlier in the current period than the budget's
   * start date, per currency as booked: not counted, and said so on the card.
   */
  beforeStartSpending: UnconvertedSpending[];
  /** Charges of active subscriptions paid from it still to come this period, in its currency. */
  subscriptionReserve: SubscriptionReserve;
}

export interface SubscriptionReserve {
  amount: number;
  items: Array<{ subscriptionId: string; vendorName: string; amount: number }>;
}

/** Subscriptions paid from a set of budgets, with the charge days already paid ahead. */
interface LinkedSubscriptions {
  subscriptions: Subscription[];
  paidAhead: Map<string, Set<string>>;
}

/** Spending left out of a budget's figure: no rate from its currency to the budget's. */
export interface UnconvertedSpending {
  currency: string;
  amount: number;
}

@Injectable()
export class BudgetsService {
  private readonly logger = new Logger(BudgetsService.name);

  constructor(
    @InjectRepository(Budget)
    private readonly budgetRepository: Repository<Budget>,
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    @InjectRepository(Goal)
    private readonly goalRepository: Repository<Goal>,
    private readonly notificationsService: NotificationsService,
    private readonly auditService: AuditService,
    private readonly workspaceCurrency: WorkspaceCurrencyService,
    @Optional()
    @InjectRepository(Category)
    private readonly categoryRepository?: Repository<Category>,
    @Optional()
    @InjectRepository(Wallet)
    private readonly walletRepository?: Repository<Wallet>,
    @Optional()
    private readonly exchangeRatesService?: ExchangeRatesService,
    @Optional()
    private readonly eventEmitter?: EventEmitter2,
    @Optional()
    @InjectRepository(Subscription)
    private readonly subscriptionRepository?: Repository<Subscription>,
    @Optional()
    @InjectRepository(SubscriptionCharge)
    private readonly subscriptionChargeRepository?: Repository<SubscriptionCharge>,
    @Optional() private readonly payPeriods?: PayPeriodService,
  ) {}

  /** The budget's period that `at` falls in; a monthly one runs over the workspace's month. */
  async periodRange(budget: Pick<Budget, 'periodType' | 'workspaceId'>, at: Date) {
    const payPeriod = await this.payPeriods?.contextFor(budget.workspaceId);
    return computePeriodRange(budget.periodType, at, payPeriod);
  }

  async create(workspaceId: string, userId: string, dto: CreateBudgetBody): Promise<Budget> {
    const goalId = dto.goalId ?? null;
    const periodType = toEnum(BudgetPeriodType, dto.periodType);

    // Scoped by goal as well as category: the household grocery limit and the
    // "food during the move" limit are different intents over the same
    // category, and only a second *unattached* budget is still a duplicate.
    const existing = await this.budgetRepository.findOne({
      where: {
        workspaceId,
        categoryId: dto.categoryId,
        periodType,
        goalId: goalId ?? IsNull(),
      },
    });

    if (existing) {
      throw new ConflictException(appError('BUDGET_ALREADY_EXISTS', { period: dto.periodType }));
    }

    assertWindowOrdered(dto.startsOn, dto.endsOn);
    await this.assertCategoryInWorkspace(dto.categoryId, workspaceId);
    await this.assertGoalInWorkspace(dto.goalId, workspaceId);

    const { start } = await this.periodRange({ periodType, workspaceId }, new Date());

    const budget = this.budgetRepository.create({
      workspaceId,
      createdById: userId,
      name: dto.name,
      categoryId: dto.categoryId,
      limitAmount: dto.limitAmount,
      currency: await this.workspaceCurrency.resolveFor(workspaceId, dto.currency),
      periodType,
      rolloverMode: toEnum(BudgetRolloverMode, dto.rolloverMode) ?? BudgetRolloverMode.NONE,
      currentPeriodStart: start,
      goalId,
      startsOn: dto.startsOn ?? null,
      endsOn: dto.endsOn ?? null,
    });

    const saved = await this.budgetRepository.save(budget);
    await this.audit({
      workspaceId,
      actorType: ActorType.USER,
      actorId: userId,
      entityType: EntityType.BUDGET,
      entityId: saved.id,
      action: AuditAction.CREATE,
      diff: { before: null, after: budgetSnapshot(saved) },
      meta: { categoryId: saved.categoryId, goalId: saved.goalId ?? null },
    });
    return saved;
  }

  /** Every budget with its spending in the period `at` falls in: today unless asked for another day. */
  async findAll(workspaceId: string, at: Date = new Date()): Promise<BudgetWithSpending[]> {
    const budgets = await this.budgetRepository.find({
      where: { workspaceId },
      relations: {
        category: true,
      },
      order: { name: 'ASC' },
    });

    const linked = await this.linkedSubscriptions(workspaceId, budgets);
    return Promise.all(budgets.map(budget => this.attachSpending(budget, at, linked)));
  }

  async findOne(id: string, workspaceId: string): Promise<BudgetWithSpending> {
    const budget = await this.budgetRepository.findOne({
      where: { id, workspaceId },
      relations: {
        category: true,
      },
    });
    assertFound(budget, 'Budget');
    const linked = await this.linkedSubscriptions(workspaceId, [budget]);
    return this.attachSpending(budget, new Date(), linked);
  }

  async update(
    id: string,
    workspaceId: string,
    userId: string,
    dto: UpdateBudgetBody,
  ): Promise<Budget> {
    const budget = await this.budgetRepository.findOne({
      where: { id, workspaceId },
    });
    assertFound(budget, 'Budget');
    assertWindowOrdered(
      dto.startsOn === undefined ? budget.startsOn : dto.startsOn,
      dto.endsOn === undefined ? budget.endsOn : dto.endsOn,
    );
    await this.assertGoalInWorkspace(dto.goalId, workspaceId);
    const before = budgetSnapshot(budget);
    // The history is worked out from the limit before the update is assigned.
    Object.assign(budget, dto, limitHistoryAfter(budget, dto));
    const saved = await this.budgetRepository.save(budget);
    await this.audit({
      workspaceId,
      actorType: ActorType.USER,
      actorId: userId,
      entityType: EntityType.BUDGET,
      entityId: id,
      action: AuditAction.UPDATE,
      diff: { before, after: budgetSnapshot(saved) },
      meta: { name: saved.name },
    });
    return saved;
  }

  async remove(id: string, workspaceId: string, userId: string): Promise<void> {
    const budget = await this.budgetRepository.findOne({
      where: { id, workspaceId },
    });
    assertFound(budget, 'Budget');
    const before = budgetSnapshot(budget);
    await this.budgetRepository.remove(budget);
    await this.audit({
      workspaceId,
      actorType: ActorType.USER,
      actorId: userId,
      entityType: EntityType.BUDGET,
      entityId: id,
      action: AuditAction.DELETE,
      diff: { before, after: null },
      meta: { categoryId: before.categoryId, goalId: before.goalId },
    });
  }

  async getTopBudgets(workspaceId: string, limit = 5): Promise<BudgetWithSpending[]> {
    const all = await this.findAll(workspaceId);
    return all.sort((a, b) => (b.percentUsed ?? -1) - (a.percentUsed ?? -1)).slice(0, limit);
  }

  /**
   * Alerts for the current period, and for each closed period one of `days`
   * falls in: rows confirmed only now (a statement for last month approved
   * this month) can push a month that is over past its limit.
   */
  async checkBudgetAlerts(
    workspaceId: string,
    categoryId?: string,
    days: Date[] = [],
  ): Promise<void> {
    // A spend in a subcategory counts against the budgets up its tree too.
    const where: Record<string, unknown> = { workspaceId };
    if (categoryId) {
      where.categoryId = In(await this.categoryChainFor(workspaceId, categoryId));
    }
    const budgets = await this.budgetRepository.find({
      where: where as any,
      relations: {
        category: true,
      },
    });
    const deps = {
      budgets: this.budgetRepository,
      notifications: this.notificationsService,
      events: this.eventEmitter,
    };
    const now = new Date();
    for (const budget of budgets) {
      const current = await this.periodRange(budget, now);
      // A budget outside its window governs nothing then, so it must not warn:
      // a project budget that ended in August goes quiet, not fire every month.
      if (clampToWindow(current, budget)) {
        await alertCurrentPeriod(deps, budget, await this.measure(budget, now), current);
      }
      const seen = new Set<number>();
      const past: MeasuredPeriod[] = [];
      for (const day of days) {
        const period = await this.periodRange(budget, day);
        const ended = period.end.getTime() < current.start.getTime();
        // Nobody planned against a budget that did not exist yet.
        const dayAfter = new Date(
          period.end.getFullYear(),
          period.end.getMonth(),
          period.end.getDate() + 1,
        );
        const before = budget.createdAt && dayAfter <= new Date(budget.createdAt);
        if (!ended || before || seen.has(period.start.getTime())) continue;
        seen.add(period.start.getTime());
        if (!clampToWindow(period, budget)) continue;
        past.push({ period, measured: await this.measure(budget, day) });
      }
      await alertPastPeriods(deps, budget, past);
    }
  }

  /** Alerts for the periods the given rows fall in, as they start to count (batched: see there). */
  async checkAlertsForRows(workspaceId: string, transactionIds: string[]): Promise<void> {
    await alertForPostedRows(
      {
        budgets: this.budgetRepository,
        notifications: this.notificationsService,
        events: this.eventEmitter,
        transactions: this.transactionRepository,
        categories: this.categoryRepository,
        exchangeRates: this.exchangeRatesService,
        payPeriods: this.payPeriods,
      },
      workspaceId,
      transactionIds,
    );
  }

  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT)
  async resetPeriodAlertFlags(): Promise<void> {
    const budgets = await this.budgetRepository.find({
      where: [
        { alertAt80Sent: true, workspace: STANDARD_WORKSPACE },
        { alertAt100Sent: true, workspace: STANDARD_WORKSPACE },
      ],
    });

    const now = new Date();
    let resetCount = 0;

    for (const budget of budgets) {
      const { start } = await this.periodRange(budget, now);
      const currentStart = parseDateOnly(budget.currentPeriodStart);

      if (start.getTime() > currentStart.getTime()) {
        budget.currentPeriodStart = start;
        budget.alertAt80Sent = false;
        budget.alertAt100Sent = false;
        await this.budgetRepository.save(budget);
        resetCount++;
      }
    }

    if (resetCount > 0) {
      this.logger.log(`Reset alert flags for ${resetCount} budgets (new period)`);
    }
  }

  /** The audit trail is a side record: failing to write it must not fail the budget change. */
  private async audit(event: CreateAuditEventDto): Promise<void> {
    try {
      await this.auditService.createEvent(event);
    } catch (error) {
      this.logger.warn(
        `Failed to record audit event ${event.action} for budget ${event.entityId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /**
   * A budget may only point at a goal of its own workspace. Nothing else in
   * this module cross-checks a foreign id, and `update` assigns the DTO blindly,
   * so without this a crafted `goalId` would link across tenants.
   *
   * Soft-deleted goals are excluded by TypeORM's default scope, so an archived
   * goal cannot be attached either.
   */
  /** The id came from the request: another workspace's category is "not found". */
  private async assertCategoryInWorkspace(categoryId: string, workspaceId: string): Promise<void> {
    const category = await this.categoryRepository?.findOne({
      where: { id: categoryId, workspaceId },
    });
    assertFound(category, 'Category');
  }

  private async assertGoalInWorkspace(
    goalId: string | null | undefined,
    workspaceId: string,
  ): Promise<void> {
    if (!goalId) {
      return;
    }
    const goal = await this.goalRepository.findOne({ where: { id: goalId, workspaceId } });
    assertFound(goal, 'Goal');
  }

  private async attachSpending(
    budget: Budget,
    now: Date,
    linked: LinkedSubscriptions,
  ): Promise<BudgetWithSpending> {
    const measured = await this.measure(budget, now);
    return Object.assign(budget, {
      ...measured,
      ...periodPosition(budget, now, await this.payPeriods?.contextFor(budget.workspaceId)),
      subscriptionReserve: await this.subscriptionReserve(budget, now, linked),
    });
  }

  /**
   * The active subscriptions paid from any of these budgets, and the charge
   * days from today on that a payment made ahead of them already covers: a
   * payment before its date leaves the next charge where it was.
   */
  private async linkedSubscriptions(
    workspaceId: string,
    budgets: Budget[],
  ): Promise<LinkedSubscriptions> {
    const linked: LinkedSubscriptions = { subscriptions: [], paidAhead: new Map() };
    if (!this.subscriptionRepository || budgets.length === 0) return linked;
    linked.subscriptions = await this.subscriptionRepository.find({
      where: {
        workspaceId,
        status: SubscriptionStatus.ACTIVE,
        budgetId: In(budgets.map(budget => budget.id)),
      },
      select: {
        id: true,
        budgetId: true,
        vendorName: true,
        amount: true,
        currency: true,
        frequency: true,
        nextChargeDate: true,
      },
      order: { vendorName: 'ASC' },
    });
    if (!this.subscriptionChargeRepository || linked.subscriptions.length === 0) return linked;
    const charges = await this.subscriptionChargeRepository.find({
      where: {
        workspaceId,
        subscriptionId: In(linked.subscriptions.map(subscription => subscription.id)),
        chargeDate: MoreThanOrEqual(addMonthsClamped(localDay(new Date()), -19) as unknown as Date),
      },
      select: { subscriptionId: true, expectedDate: true, chargeDate: true },
    });
    linked.paidAhead = paidAheadDays(charges, linked.subscriptions, localDay(new Date()));
    return linked;
  }

  /**
   * What the budget's subscriptions will still take this period: each charge
   * from today (or the period's start, if later) to the period's end. Paid
   * ones are behind today and their rows are in spentAmount already; a payment
   * made early has moved the next charge past it. A subscription in a currency
   * with no rate to the budget's is left out rather than counted one to one.
   */
  private async subscriptionReserve(
    budget: Budget,
    now: Date,
    linked: LinkedSubscriptions,
  ): Promise<SubscriptionReserve> {
    const reserve: SubscriptionReserve = { amount: 0, items: [] };
    const subscriptions = linked.subscriptions.filter(
      subscription => subscription.budgetId === budget.id,
    );
    const period = clampToWindow(await this.periodRange(budget, now), budget);
    if (!period || subscriptions.length === 0) return reserve;
    const today = new Date();
    const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const from = period.start > startOfToday ? period.start : startOfToday;
    if (from > period.end) return reserve;

    let total = 0;
    for (const subscription of subscriptions) {
      const count = countChargesBetween(
        subscription.nextChargeDate,
        subscription.frequency,
        from,
        period.end,
        linked.paidAhead.get(subscription.id),
      );
      if (count === 0) continue;
      const rate = await this.rateOrNull(
        subscription.currency,
        budget.currency,
        today,
        budget.workspaceId,
      );
      if (rate === null) continue;
      const amount = Number(subscription.amount) * count * rate;
      total += amount;
      reserve.items.push({
        subscriptionId: subscription.id,
        vendorName: subscription.vendorName,
        amount: roundToScale(amount),
      });
    }
    reserve.amount = roundToScale(total);
    return reserve;
  }

  /**
   * Spending, the amount available and the percentage for the period `now`
   * falls in. Clamped rather than skipped: a budget that started on the 10th
   * reports the part of the month it actually governs, and one whose window
   * has closed reports nothing instead of the whole month's spending against a
   * limit that no longer applies. A budget on a parent category counts its
   * subcategories too.
   */
  private async measure(
    budget: Budget,
    now: Date,
  ): Promise<
    Pick<
      BudgetWithSpending,
      | 'spentAmount'
      | 'percentUsed'
      | 'availableAmount'
      | 'carriedAmount'
      | 'missing'
      | 'unconvertedSpending'
      | 'beforeStartSpending'
    >
  > {
    const range = await this.periodRange(budget, now);
    // A past period (a budget seen as of an earlier day) at the limit it had then.
    const limitAmount = limitAt(budget, range.end);
    const period = clampToWindow(range, budget);
    if (!period) {
      return {
        spentAmount: 0,
        percentUsed: 0,
        availableAmount: limitAmount,
        carriedAmount: 0,
        missing: [],
        unconvertedSpending: [],
        beforeStartSpending: [],
      };
    }
    const categoryIds = await this.categoryIdsFor(budget.workspaceId, budget.categoryId);
    const {
      spent: spentAmount,
      unconverted,
      missing: spentMissing,
    } = await this.computeSpending(budget, categoryIds, period.start, period.end);
    const previousSpent =
      budget.rolloverMode && budget.rolloverMode !== BudgetRolloverMode.NONE
        ? await this.previousPeriodsSpent(budget, categoryIds, range.start)
        : [];
    const previousMissing = previousSpent.flatMap(period => period.missing);
    const { carriedAmount, availableAmount } = resolveAvailable(
      limitAmount,
      budget.rolloverMode,
      previousSpent,
    );
    return {
      spentAmount: spentAmount === null ? null : roundToScale(spentAmount),
      percentUsed: percentOf(spentAmount, availableAmount),
      availableAmount,
      carriedAmount,
      missing: mergeMissing([...spentMissing, ...previousMissing]),
      unconvertedSpending: unconverted,
      beforeStartSpending:
        period.start.getTime() > range.start.getTime()
          ? await this.spendingBeforeStart(budget, categoryIds, range.start, period.start)
          : [],
    };
  }

  /**
   * The category's spending from the period's first day up to the day before
   * the budget starts, per currency as booked. A budget started mid-period
   * leaves it out, which reads as "nothing spent" unless the card says so.
   */
  private async spendingBeforeStart(
    budget: Budget,
    categoryIds: string[],
    periodStart: Date,
    budgetStart: Date,
  ): Promise<UnconvertedSpending[]> {
    const dayBefore = new Date(
      budgetStart.getFullYear(),
      budgetStart.getMonth(),
      budgetStart.getDate() - 1,
    );
    const rows = await spendingRows(
      this.transactionRepository,
      budget.workspaceId,
      categoryIds,
      periodStart,
      dayBefore,
    );
    const byCurrency = new Map<string, number>();
    for (const row of rows) {
      const currency = (row.currency || budget.currency).toUpperCase();
      byCurrency.set(currency, (byCurrency.get(currency) ?? 0) + Number.parseFloat(row.amount));
    }
    // Refunds can net a currency to nothing or below: such a line says nothing.
    return [...byCurrency]
      .filter(([, amount]) => amount > 0.005)
      .map(([currency, amount]) => ({ currency, amount: roundToScale(amount) }));
  }

  /**
   * Spending and limit per previous period, oldest first, since the budget began (its
   * window start, else its creation): all of them up to ROLLOVER_MAX_PERIODS, so an old
   * overspend or saving never drops out of the carry. One query covers the whole history.
   */
  async previousPeriodsSpent(
    budget: Budget,
    categoryIds: string[],
    currentStart: Date,
  ): Promise<Array<PastPeriod & { end: Date; missing: MissingRate[] }>> {
    const began = budget.startsOn
      ? parseDateOnly(budget.startsOn)
      : budget.createdAt
        ? new Date(budget.createdAt)
        : currentStart;
    const payPeriod = await this.payPeriods?.contextFor(budget.workspaceId);
    const periods = previousPeriods(budget, currentStart, began, ROLLOVER_MAX_PERIODS, payPeriod);
    if (periods.length === 0) return [];
    const rows = await spendingRows(
      this.transactionRepository,
      budget.workspaceId,
      categoryIds,
      periods[0].start,
      periods[periods.length - 1].end,
    );
    const converted = await this.inBudgetCurrency(budget, rows);
    return pastPeriods(budget, periods, converted).map((period, index) => ({
      ...period,
      missing: missingFromRows(
        converted.filter(row => {
          const at = parseDateOnly(row.date).getTime();
          return at >= periods[index].start.getTime() && at <= periods[index].end.getTime();
        }),
      ),
    }));
  }

  /** The category and every category under it; just the category when the tree is not available. */
  async categoryIdsFor(workspaceId: string, categoryId: string): Promise<string[]> {
    if (!this.categoryRepository) return [categoryId];
    const ids = [categoryId];
    let frontier = [categoryId];
    // Bounded: a category tree deeper than this is a mistake, not a feature.
    for (let depth = 0; depth < 5 && frontier.length > 0; depth++) {
      const children = await this.categoryRepository.find({
        where: { workspaceId, parentId: In(frontier) },
        select: {
          id: true,
        },
      });
      frontier = children.map(child => child.id).filter(id => !ids.includes(id));
      ids.push(...frontier);
    }
    return ids;
  }

  /** The category and its ancestors: the budgets a spend in this category counts against. */
  private async categoryChainFor(workspaceId: string, categoryId: string): Promise<string[]> {
    const ids = [categoryId];
    if (!this.categoryRepository) return ids;
    let current = await this.categoryRepository.findOne({ where: { id: categoryId, workspaceId } });
    for (let depth = 0; depth < 5 && current?.parentId; depth++) {
      if (ids.includes(current.parentId)) break;
      ids.push(current.parentId);
      current = await this.categoryRepository.findOne({
        where: { id: current.parentId, workspaceId },
      });
    }
    return ids;
  }

  /**
   * What booking an expense would do: which budgets it pushes over their
   * available amount, and whether it takes the default account below zero.
   * Advice, not a gate: the entry is still allowed.
   */
  async getImpact(workspaceId: string, dto: BudgetImpactQuery): Promise<BudgetImpact> {
    const now = dto.date ? parseDateOnly(dto.date) : new Date();
    const currency = (dto.currency || '').toUpperCase();
    const chain = await this.categoryChainFor(workspaceId, dto.categoryId);
    const budgets = await this.budgetRepository.find({
      where: { workspaceId, categoryId: In(chain) },
      relations: {
        category: true,
      },
    });
    const affected: BudgetImpactRow[] = [];
    for (const budget of budgets) {
      if (!overlapsWindow({ start: now, end: now }, budget)) continue;
      // At the entry's own day, the rate its spending will be counted at.
      const amount = await this.inCurrency(dto.amount, currency, budget.currency, now, workspaceId);
      if (amount === null) continue;
      const { spentAmount, availableAmount } = await this.measure(budget, now);
      const remainingAfter =
        availableAmount === null || spentAmount === null
          ? null
          : roundToScale(availableAmount - spentAmount - amount);
      affected.push({
        id: budget.id,
        name: budget.name,
        categoryName: budget.category?.name ?? null,
        currency: budget.currency,
        availableAmount,
        spentAmount,
        remainingAfter,
        exceeds: remainingAfter === null ? null : remainingAfter < 0,
      });
    }
    return {
      budgets: affected,
      account: await this.accountImpact(workspaceId, dto.walletId, dto.amount, currency),
    };
  }

  /** The account a manual entry would leave, as the person picked it. */
  private async accountImpact(
    workspaceId: string,
    walletId: string | null | undefined,
    amount: number,
    currency: string,
  ): Promise<BudgetImpact['account']> {
    if (!(this.walletRepository && this.exchangeRatesService && walletId)) return null;
    const wallet = await this.walletRepository.findOne({
      where: { id: walletId, workspaceId, isActive: true },
    });
    if (!wallet) return null;
    const converted = await this.inCurrency(
      amount,
      currency,
      wallet.currency,
      new Date(),
      workspaceId,
    );
    if (converted === null) return null;
    // As the Accounts page reads it: a row in another currency at its own day's rate.
    const ledgers = await walletLedgers(
      this.transactionRepository,
      this.exchangeRatesService,
      workspaceId,
      [wallet],
    );
    const balance = Number(wallet.initialBalance) + (ledgers.get(wallet.id)?.net ?? 0);
    const balanceAfter = roundToScale(balance - converted);
    return {
      walletId: wallet.id,
      name: wallet.name,
      currency: wallet.currency,
      balance: roundToScale(balance),
      balanceAfter,
      overdraws: balanceAfter < 0,
    };
  }

  /** The rate from one currency to another on a day: 1 for the same one, null when none is known. */
  async rateOrNull(
    from: string,
    to: string,
    day: Date,
    workspaceId: string,
  ): Promise<number | null> {
    if (!from || from.toUpperCase() === to.toUpperCase()) return 1;
    if (!this.exchangeRatesService) return null;
    return this.exchangeRatesService
      .getRateOrNull(from.toUpperCase(), to.toUpperCase(), day, workspaceId)
      .catch(() => null);
  }

  /** `amount` in `to` at `day`'s rate; null when the two currencies differ and no rate is known. */
  private async inCurrency(
    amount: number,
    from: string,
    to: string,
    day: Date,
    workspaceId: string,
  ): Promise<number | null> {
    const rate = await this.rateOrNull(from || to, to, day, workspaceId);
    return rate === null ? null : amount * rate;
  }

  /**
   * The period's spending in the budget's currency. Rows in another currency
   * are converted at the rate of their own day; a row with no rate is left out
   * and reported, never counted one to one (500 UAH is not 500 USD).
   */
  async computeSpending(
    budget: Budget,
    categoryIds: string[],
    start: Date,
    end: Date,
  ): Promise<{ spent: number | null; unconverted: UnconvertedSpending[]; missing: MissingRate[] }> {
    const rows = await spendingRows(
      this.transactionRepository,
      budget.workspaceId,
      categoryIds,
      start,
      end,
    );
    const converted = await this.inBudgetCurrency(budget, rows);
    let spent = 0;
    const missing = new Map<string, number>();
    for (const row of converted) {
      if (row.value !== null) {
        spent += row.value;
      } else {
        missing.set(row.currency, (missing.get(row.currency) ?? 0) + row.amount);
      }
    }
    const unconverted = [...missing]
      .filter(([, amount]) => amount > 0.005)
      .map(([currency, amount]) => ({ currency, amount: roundToScale(amount) }));
    const gaps = missingFromRows(converted);
    // Refunds may outweigh a period's spending; nothing is spent below zero. A row with no rate
    // makes it unknown: the smaller sum would read as room that may not be there.
    return { spent: gaps.length > 0 ? null : Math.max(0, spent), unconverted, missing: gaps };
  }

  /**
   * Each row's amount in the budget's currency (`value`), or null when no rate
   * exists for its day. A row with no currency is taken to be in the budget's.
   */
  private async inBudgetCurrency(
    budget: Budget,
    rows: SpendingRow[],
  ): Promise<
    Array<{ date: string | Date; currency: string; amount: number; value: number | null }>
  > {
    const target = budget.currency.toUpperCase();
    // One lookup per currency and day, however many rows share them.
    const lookups = new Map<string, Promise<number | null>>();
    const rateOn = (currency: string, date: string | Date) => {
      const key = `${currency}@${date instanceof Date ? date.toISOString() : date}`;
      if (!lookups.has(key)) {
        lookups.set(
          key,
          this.exchangeRatesService
            ? this.exchangeRatesService
                .getRateOrNull(currency, target, date, budget.workspaceId)
                .catch(() => null)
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
        };
      }),
    );
  }
}

export interface BudgetImpactRow {
  id: string;
  name: string;
  categoryName: string | null;
  currency: string;
  availableAmount: number | null;
  spentAmount: number | null;
  remainingAfter: number | null;
  exceeds: boolean | null;
}

export interface BudgetImpact {
  budgets: BudgetImpactRow[];
  account: {
    walletId: string;
    name: string;
    currency: string;
    balance: number;
    balanceAfter: number;
    overdraws: boolean;
  } | null;
}

/** The fields a person edits, with decimals as numbers so an unchanged limit does not read as changed. */
function budgetSnapshot(budget: Budget) {
  return {
    name: budget.name,
    categoryId: budget.categoryId,
    limitAmount: Number(budget.limitAmount),
    currency: budget.currency,
    periodType: budget.periodType,
    rolloverMode: budget.rolloverMode ?? BudgetRolloverMode.NONE,
    goalId: budget.goalId ?? null,
    startsOn: budget.startsOn ?? null,
    endsOn: budget.endsOn ?? null,
  };
}
