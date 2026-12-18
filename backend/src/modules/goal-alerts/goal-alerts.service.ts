import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, LessThanOrEqual, Not, type Repository } from 'typeorm';
import { clockDate } from '../../common/utils/workspace-clock.util';
import { Goal } from '../../entities';
import { GoalPaceAlert } from '../../entities/goal-pace-alert.entity';
import { NotificationCategory, NotificationSeverity } from '../../entities/notification.entity';
import { Transaction } from '../../entities/transaction.entity';
import { Workspace } from '../../entities/workspace.entity';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import {
  type GoalPaceProblem,
  type GoalPaceState,
  isPaceProblem,
  isWorse,
  paceSeverity,
  paceState,
} from '../goals/goal-pace';
import { type GoalPaceAssessment, GoalPaceService } from '../goals/goal-pace.service';
import type { NotificationParam } from '../notifications/notification-params';
import { NotificationsService } from '../notifications/notifications.service';
import { localMidnight } from '../pay-period/pay-period-dates';
import { categorySpike } from './category-spike';
import { GOAL_ALERT_TYPES, goalAlertParams } from './goal-alert-message';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** The sweep never runs at quite the same moment: without this it would miss its own turn by milliseconds. */
const SLACK_MS = 4 * HOUR_MS;
/** The same goal is brought up at most this often, however fast it gets worse. */
const GOAL_INTERVAL_MS = 7 * DAY_MS - SLACK_MS;
/** One goal a day per workspace. */
const WORKSPACE_INTERVAL_MS = DAY_MS - SLACK_MS;
/** A date that passed longer ago is history, not news. */
const OVERDUE_NEWS_DAYS = 7;

interface Candidate {
  goal: Goal;
  assessment: GoalPaceAssessment;
  state: GoalPaceState;
  /** What was known before, to go back to when the message could not be sent. */
  alert: GoalPaceAlert | undefined;
}

/** Tells a workspace's members, sparingly, that a goal will not make its date. */
@Injectable()
export class GoalAlertsService {
  private readonly logger = new Logger(GoalAlertsService.name);

  constructor(
    @InjectRepository(Goal)
    private readonly goalRepository: Repository<Goal>,
    @InjectRepository(GoalPaceAlert)
    private readonly alertRepository: Repository<GoalPaceAlert>,
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    @InjectRepository(Workspace)
    private readonly workspaceRepository: Repository<Workspace>,
    private readonly exchangeRatesService: ExchangeRatesService,
    private readonly paceService: GoalPaceService,
    private readonly notificationsService: NotificationsService,
  ) {}

  /** Takes back what no longer holds, then tells the gravest new problem. Returns the goal told about. */
  async checkWorkspace(workspaceId: string, at = new Date()): Promise<string | null> {
    const today = await clockDate(this.workspaceRepository, workspaceId, at);
    const [goals, alerts] = await Promise.all([
      this.goalRepository.find({
        // A goal marked done is over, whatever its date or balance says now.
        where: { workspaceId, targetDate: Not(IsNull()), completedAt: IsNull() },
        order: { createdAt: 'ASC' },
      }),
      this.alertRepository.find({ where: { workspaceId } }),
    ]);
    const told = new Map(alerts.map(alert => [alert.goalId, alert]));

    const candidates: Candidate[] = [];
    for (const goal of goals) {
      const alert = told.get(goal.id);
      const candidate = await this.review(goal, alert, today).catch((error: unknown) => {
        // One goal failing must not cost the others their turn.
        this.logger.error(`Goal ${goal.id} could not be assessed: ${messageOf(error)}`);
        return null;
      });
      if (candidate && (!alert || at.getTime() - alert.sentAt.getTime() >= GOAL_INTERVAL_MS)) {
        candidates.push(candidate);
      }
    }

    const toldToday = alerts.some(
      alert => at.getTime() - alert.sentAt.getTime() < WORKSPACE_INTERVAL_MS,
    );
    const [gravest] = candidates.sort(
      (a, b) => paceSeverity(b.state.problem) - paceSeverity(a.state.problem),
    );
    if (toldToday || !gravest || !(await this.claim(gravest, at))) return null;
    try {
      // Its terms may have changed, or it may be gone, since it was assessed.
      if (!(await this.isAsAssessed(gravest.goal))) {
        await this.unclaim(gravest, at);
        return null;
      }
      await this.tell(gravest, today);
    } catch (error) {
      await this.unclaim(gravest, at);
      throw error;
    }
    return (await this.stillHolds(gravest, at)) ? gravest.goal.id : null;
  }

  /** Removes what was said about a goal, keeping when it was said. */
  async retire(workspaceId: string, goalId: string): Promise<void> {
    await this.alertRepository.update(
      { goalId, workspaceId },
      { problem: null, forecastMonth: null },
    );
    await this.removeNotifications(workspaceId, goalId);
  }

  /** The goal when there is something new to say about it; takes the last message back if it got better. */
  private async review(
    goal: Goal,
    alert: GoalPaceAlert | undefined,
    today: Date,
  ): Promise<Candidate | null> {
    const assessment = await this.paceService.assess(goal.id, goal.workspaceId, today);
    const { plan, verdict } = assessment;
    const previous = stateOf(alert);
    // No verdict is not good news: what was said stays said. Only "is not growing" is
    // answered by the first money to come in.
    if (verdict === 'unknown') return null;
    if (verdict === 'restarted' && previous?.problem !== 'stalled') return null;
    const oldNews = verdict === 'overdue' && daysPast(goal.targetDate, today) > OVERDUE_NEWS_DAYS;
    if (oldNews && previous?.problem === 'overdue') return null;
    if (!isPaceProblem(verdict) || oldNews) {
      if (previous) await this.retire(goal.workspaceId, goal.id);
      return null;
    }
    const state = paceState(verdict, plan);
    if (previous && paceSeverity(verdict) < paceSeverity(previous.problem)) {
      // The plan still cannot be carried; a month of income is only missing from the data.
      if (previous.problem === 'not_feasible' && plan.status === 'not_feasible') return null;
      await this.retire(goal.workspaceId, goal.id);
      // Remembered as the milder problem, so that one is not announced as news.
      await this.alertRepository.update({ goalId: goal.id, workspaceId: goal.workspaceId }, state);
      return null;
    }
    return isWorse(previous, state) ? { goal, assessment, state, alert } : null;
  }

  /** True for the one caller whose write went through. */
  private async claim({ goal, state }: Candidate, at: Date): Promise<boolean> {
    const row = { goalId: goal.id, workspaceId: goal.workspaceId, ...state, sentAt: at };
    const inserted = await this.alertRepository
      .createQueryBuilder()
      .insert()
      .values(row)
      .orIgnore()
      .returning('goal_id')
      .execute();
    if ((inserted.raw as unknown[]).length > 0) return true;
    const updated = await this.alertRepository.update(
      {
        goalId: goal.id,
        workspaceId: goal.workspaceId,
        sentAt: LessThanOrEqual(new Date(at.getTime() - GOAL_INTERVAL_MS)),
      },
      { ...state, sentAt: at },
    );
    return (updated.affected ?? 0) > 0;
  }

  /** Gives the turn back with nothing said, so the next sweep judges the goal afresh. */
  private async unclaim({ goal, alert }: Candidate, at: Date): Promise<void> {
    const mine = { goalId: goal.id, workspaceId: goal.workspaceId, sentAt: at };
    if (!alert) {
      await this.alertRepository.delete(mine);
      return;
    }
    const { problem, forecastMonth, sentAt } = alert;
    try {
      // Sending may have taken the message before it away already: let neither stand.
      await this.removeNotifications(goal.workspaceId, goal.id);
      await this.alertRepository.update(mine, { problem: null, forecastMonth: null, sentAt });
    } catch (error) {
      // It may still be there: remembered, so that it is taken back once the goal recovers.
      await this.alertRepository.update(mine, { problem, forecastMonth, sentAt });
      throw error;
    }
  }

  private async isAsAssessed({ id, workspaceId, updatedAt }: Goal): Promise<boolean> {
    const now = await this.goalRepository.findOne({
      where: { id, workspaceId },
      select: { id: true, updatedAt: true },
    });
    return now?.updatedAt.getTime() === updatedAt.getTime();
  }

  /** The goal may have been edited or deleted while its message was written: then the message goes too. */
  private async stillHolds({ goal, state }: Candidate, at: Date): Promise<boolean> {
    const { workspaceId } = goal;
    const holds = await this.alertRepository.existsBy({
      goalId: goal.id,
      workspaceId,
      problem: state.problem,
      sentAt: at,
    });
    if (!holds) await this.removeNotifications(workspaceId, goal.id);
    return holds;
  }

  private async tell({ goal, assessment, state }: Candidate, today: Date): Promise<void> {
    const { workspaceId } = goal;
    const type = GOAL_ALERT_TYPES[state.problem];
    const note = state.problem === 'overdue' ? null : await this.spendingNote(workspaceId, today);
    // One line per goal: the new message replaces the one before it.
    await this.removeNotifications(workspaceId, goal.id);
    const failures: unknown[] = [];
    const sent = await this.notificationsService.createForWorkspaceMembers({
      workspaceId,
      type,
      category: NotificationCategory.WORKSPACE_ACTIVITY,
      severity: NotificationSeverity.WARN,
      messageKey: type,
      messageParams: goalAlertParams(goal.name, assessment, note),
      entityType: 'goal',
      entityId: goal.id,
      meta: { goalId: goal.id },
      onError: error => failures.push(error),
    });
    // Nobody got it, and not because they switched it off. Those who did are not told twice.
    if (sent === 0 && failures.length > 0) throw failures[0];
  }

  /** The note is an extra: failing to work it out must not hold back the message. */
  private async spendingNote(workspaceId: string, today: Date): Promise<NotificationParam | null> {
    try {
      return await categorySpike(
        {
          transactionRepository: this.transactionRepository,
          workspaceRepository: this.workspaceRepository,
          exchangeRatesService: this.exchangeRatesService,
        },
        workspaceId,
        today,
      );
    } catch (error) {
      this.logger.warn(`No spending note for workspace ${workspaceId}: ${messageOf(error)}`);
      return null;
    }
  }

  private async removeNotifications(workspaceId: string, goalId: string): Promise<void> {
    await this.notificationsService.removeForWorkspace(
      workspaceId,
      Object.values(GOAL_ALERT_TYPES),
      { goalId },
    );
  }
}

function stateOf(alert: GoalPaceAlert | undefined): GoalPaceState | null {
  return alert?.problem
    ? { problem: alert.problem as GoalPaceProblem, forecastMonth: alert.forecastMonth }
    : null;
}

function daysPast(targetDate: string | null, today: Date): number {
  return targetDate
    ? Math.round((today.getTime() - localMidnight(targetDate).getTime()) / DAY_MS)
    : 0;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
