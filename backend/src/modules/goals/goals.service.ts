import { ConflictException, Injectable, Logger, Optional } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Raw, type Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { assertFound } from '../../common/utils/assert-found.util';
import { roundToScale } from '../../common/utils/money.util';
import { clockToday, clockZone } from '../../common/utils/workspace-clock.util';
import { dayInZone } from '../../common/utils/workspace-time-zone.util';
import type { CreateContributionBody, CreateGoalBody, UpdateGoalBody } from '../../contracts';
import { Goal, GoalContribution } from '../../entities';
import { ActorType, AuditAction, EntityType } from '../../entities/audit-event.entity';
import { AuditService } from '../audit/audit.service';
import type { CreateAuditEventDto } from '../audit/interfaces/audit-event.interface';
import type { GoalChangedEvent } from '../notifications/events/notification-events';
import { PayPeriodService } from '../pay-period/pay-period.service';
import { periodDaysOfKey } from '../pay-period/pay-period-dates';
import { WorkspaceCurrencyService } from '../workspaces/workspace-currency.service';
import { countedLinkSql } from './counted-contribution';
import { normalizeCurrency, toNumber } from './goal-money.util';
import { GoalProgressService } from './goal-progress.service';
import { GoalTransactionLinkService } from './goal-transaction-link.service';
import {
  contributionSnapshot,
  type GoalDetail,
  type GoalWithProgress,
  goalSnapshot,
  toProgress,
} from './goal-view.util';

export type { GoalCover, GoalDetail, GoalWithProgress } from './goal-view.util';

@Injectable()
export class GoalsService {
  private readonly logger = new Logger(GoalsService.name);

  constructor(
    @InjectRepository(Goal)
    private readonly goalRepository: Repository<Goal>,
    @InjectRepository(GoalContribution)
    private readonly contributionRepository: Repository<GoalContribution>,
    private readonly auditService: AuditService,
    private readonly workspaceCurrency: WorkspaceCurrencyService,
    private readonly linkService: GoalTransactionLinkService,
    private readonly progressService: GoalProgressService,
    @Optional() private readonly payPeriods?: PayPeriodService,
    @Optional() private readonly events?: EventEmitter2,
  ) {}

  async create(
    workspaceId: string,
    userId: string,
    dto: CreateGoalBody,
    selfMemberId: string | null = null,
  ): Promise<GoalWithProgress> {
    if (dto.walletId) {
      await this.progressService.assertCanFollow(workspaceId, dto.walletId, selfMemberId);
    }
    const goal = this.goalRepository.create({
      workspaceId,
      createdById: userId,
      name: dto.name,
      targetAmount: dto.targetAmount,
      currency: await this.workspaceCurrency.resolveFor(workspaceId, dto.currency),
      targetDate: dto.targetDate ?? null,
      walletId: dto.walletId ?? null,
    });

    const saved = await this.goalRepository.save(goal);
    await this.audit({
      workspaceId,
      actorType: ActorType.USER,
      actorId: userId,
      entityType: EntityType.GOAL,
      entityId: saved.id,
      action: AuditAction.CREATE,
      diff: { before: null, after: goalSnapshot(saved) },
    });
    return this.withProgress(saved, workspaceId);
  }

  async findAll(workspaceId: string, month?: string): Promise<GoalWithProgress[]> {
    const all = await this.goalRepository.find({
      where: { workspaceId },
      order: { createdAt: 'ASC' },
    });
    // A month narrows the list to the goals that actually moved in it. The
    // month is the workspace's own (Settings → Start of the month), as the
    // card names it.
    const period = month
      ? periodDaysOfKey(await this.payPeriods?.contextFor(workspaceId), month)
      : null;
    const end = period?.until;
    const monthly = period
      ? await this.progressService.movedBetween(workspaceId, all, period.from, period.until)
      : null;
    // A month's card shows the goals still open when it ended: one marked done by then is over.
    // `until` is the day after the month (exclusive); the mark is read on the workspace's calendar.
    const zone = end ? await clockZone(this.goalRepository, workspaceId) : 'UTC';
    const openThen = (goal: Goal) =>
      !goal.completedAt || !end || dayInZone(goal.completedAt, zone) >= end;
    const goals = monthly ? all.filter(goal => monthly.has(goal.id) && openThen(goal)) : all;

    if (goals.length === 0) {
      return [];
    }

    // A month's list shows each goal as it stood when that month ended, not as it is today.
    const progress = await this.progressService.progress(workspaceId, goals, end);

    return goals.map(goal => {
      const view = toProgress(goal, progress.get(goal.id));
      // The whole-list shape stays exactly as it was; only a month-scoped
      // request grows the extra field.
      // Every listed goal is in the map: null there means it moved by an unknown amount.
      return monthly ? { ...view, contributedInMonth: monthly.get(goal.id) } : view;
    });
  }

  async findOne(id: string, workspaceId: string): Promise<GoalDetail> {
    const goal = await this.goalRepository.findOne({ where: { id, workspaceId } });
    assertFound(goal, 'Goal');

    // The movements the progress counts: a row's that is trashed or a duplicate is not one.
    const contributions = await this.contributionRepository.find({
      where: {
        goalId: goal.id,
        workspaceId,
        // Raw hands over `Alias.transactionId`, unquoted and by property name.
        transactionId: Raw(column => countedLinkSql(transactionColumn(column), ':workspaceId'), {
          workspaceId,
        }),
      },
      order: { contributionDate: 'DESC', createdAt: 'DESC' },
    });

    const [progress, linked] = await Promise.all([
      this.progressService.progress(workspaceId, [goal]),
      this.linkService.describe(workspaceId, contributions),
    ]);

    return {
      // A goal following an account lists its contributions but does not count them.
      ...toProgress(goal, progress.get(goal.id)),
      contributions: contributions.map(contribution => ({
        id: contribution.id,
        amount: toNumber(contribution.amount),
        contributionDate: contribution.contributionDate,
        note: contribution.note,
        createdAt: contribution.createdAt,
        transaction: linked.get(contribution.transactionId ?? '') ?? null,
      })),
    };
  }

  async update(
    id: string,
    workspaceId: string,
    userId: string,
    dto: UpdateGoalBody,
    selfMemberId: string | null = null,
  ): Promise<GoalWithProgress> {
    const goal = await this.goalRepository.findOne({ where: { id, workspaceId } });
    assertFound(goal, 'Goal');
    const before = goalSnapshot(goal);

    // Checked only when it changes: someone else editing the name of a goal that
    // follows its owner's own account must not be refused for the account.
    if (dto.walletId !== undefined && dto.walletId !== goal.walletId) {
      if (dto.walletId) {
        await this.progressService.assertCanFollow(workspaceId, dto.walletId, selfMemberId);
      }
      goal.walletId = dto.walletId;
    }

    if (dto.name != null) {
      goal.name = dto.name;
    }
    if (dto.targetAmount != null) {
      goal.targetAmount = dto.targetAmount;
    }
    if (dto.currency != null) {
      await this.assertCanChangeCurrency(goal, dto.currency);
      goal.currency = dto.currency;
    }
    if (dto.targetDate !== undefined) {
      goal.targetDate = dto.targetDate;
    }
    // Done twice keeps the first day; false reopens.
    if (dto.completed != null) {
      goal.completedAt = dto.completed ? (goal.completedAt ?? new Date()) : null;
    }

    await this.goalRepository.save(goal);
    this.events?.emit('goal.changed', { workspaceId, goalId: id } satisfies GoalChangedEvent);
    await this.audit({
      workspaceId,
      actorType: ActorType.USER,
      actorId: userId,
      entityType: EntityType.GOAL,
      entityId: goal.id,
      action: AuditAction.UPDATE,
      diff: { before, after: goalSnapshot(goal) },
      meta: { name: goal.name },
    });
    return this.withProgress(goal, workspaceId);
  }

  /** A contribution holds no currency of its own: a new one would relabel it one to one. */
  private async assertCanChangeCurrency(goal: Goal, currency: string): Promise<void> {
    if (normalizeCurrency(currency) === normalizeCurrency(goal.currency)) return;
    const where = { goalId: goal.id, workspaceId: goal.workspaceId };
    if (!(await this.contributionRepository.exists({ where }))) return;
    // Those the page lists: with none of them left, say what still holds the currency.
    const listed = await this.contributionRepository.exists({
      where: {
        ...where,
        transactionId: Raw(column => countedLinkSql(transactionColumn(column), ':workspaceId'), {
          workspaceId: goal.workspaceId,
        }),
      },
    });
    throw new ConflictException(
      appError(
        listed ? 'GOAL_CURRENCY_HAS_CONTRIBUTIONS' : 'GOAL_CURRENCY_HAS_HIDDEN_CONTRIBUTIONS',
      ),
    );
  }

  /**
   * Soft delete: the contribution history is a record of real money set
   * aside, so removing a goal hides it rather than erasing what happened.
   */
  async remove(id: string, workspaceId: string, userId: string): Promise<void> {
    const goal = await this.goalRepository.findOne({ where: { id, workspaceId } });
    assertFound(goal, 'Goal');
    const before = goalSnapshot(goal);
    await this.goalRepository.softRemove(goal);
    this.events?.emit('goal.changed', { workspaceId, goalId: id } satisfies GoalChangedEvent);
    await this.audit({
      workspaceId,
      actorType: ActorType.USER,
      actorId: userId,
      entityType: EntityType.GOAL,
      entityId: id,
      action: AuditAction.DELETE,
      diff: { before, after: null },
      meta: { softDeleted: true },
    });
  }

  async addContribution(
    id: string,
    workspaceId: string,
    userId: string,
    dto: CreateContributionBody,
  ): Promise<GoalDetail> {
    const goal = await this.goalRepository.findOne({ where: { id, workspaceId } });
    assertFound(goal, 'Goal');
    await this.progressService.assertCountsContributions(workspaceId, goal);

    const contribution = this.contributionRepository.create({
      goalId: goal.id,
      workspaceId,
      createdById: userId,
      amount: dto.amount,
      contributionDate:
        dto.contributionDate ?? (await clockToday(this.goalRepository, workspaceId)),
      note: dto.note ?? null,
    });
    const saved =
      dto.amount < 0
        ? await this.withdraw(goal, workspaceId, contribution)
        : await this.contributionRepository.save(contribution);
    await this.audit({
      workspaceId,
      actorType: ActorType.USER,
      actorId: userId,
      entityType: EntityType.GOAL,
      entityId: goal.id,
      action: AuditAction.UPDATE,
      description: `Added contribution of ${toNumber(saved.amount)} ${goal.currency} to goal "${goal.name}"`,
      meta: { contribution: contributionSnapshot(saved), change: 'contribution_added' },
    });

    return this.findOne(goal.id, workspaceId);
  }

  /**
   * A withdrawal takes out what was put in, never more (#1365). Withdrawals
   * from one goal queue on its row, so two at once cannot both pass the check.
   */
  private withdraw(goal: Goal, workspaceId: string, contribution: GoalContribution) {
    return this.goalRepository.manager.transaction(async manager => {
      await manager
        .getRepository(Goal)
        .findOne({ where: { id: goal.id }, lock: { mode: 'pessimistic_write' } });
      const saved = await this.progressService.contributedTotal(workspaceId, goal);
      if (roundToScale(saved + toNumber(contribution.amount)) < 0) {
        throw new ConflictException(appError('GOAL_WITHDRAWAL_OVER_SAVED'));
      }
      return manager.save(contribution);
    });
  }

  async removeContribution(
    id: string,
    contributionId: string,
    workspaceId: string,
    userId: string,
  ): Promise<GoalDetail> {
    const contribution = await this.contributionRepository.findOne({
      where: { id: contributionId, goalId: id, workspaceId },
    });
    assertFound(contribution, 'Contribution');
    const removed = contributionSnapshot(contribution);

    await this.contributionRepository.remove(contribution);
    const detail = await this.findOne(id, workspaceId);
    await this.audit({
      workspaceId,
      actorType: ActorType.USER,
      actorId: userId,
      entityType: EntityType.GOAL,
      entityId: id,
      action: AuditAction.UPDATE,
      description: `Removed contribution of ${removed.amount} ${detail.currency} from goal "${detail.name}"`,
      meta: { contribution: removed, change: 'contribution_removed' },
    });
    return detail;
  }

  /** The audit trail is a side record: failing to write it must not fail the goal change. */
  private async audit(event: CreateAuditEventDto): Promise<void> {
    try {
      await this.auditService.createEvent(event);
    } catch (error) {
      this.logger.warn(
        `Failed to record audit event ${event.action} for goal ${event.entityId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private async withProgress(goal: Goal, workspaceId: string): Promise<GoalWithProgress> {
    const progress = await this.progressService.progress(workspaceId, [goal]);
    return toProgress(goal, progress.get(goal.id));
  }
}

/** The contribution's transaction column, from the alias Raw hands over. */
function transactionColumn(column: string): string {
  return `"${column.split('.')[0].replace(/"/g, '')}"."transaction_id"`;
}
