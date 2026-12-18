import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { Goal } from '../../entities';
import { WorkspaceKind } from '../../entities/workspace.entity';
import type { GoalChangedEvent } from '../notifications/events/notification-events';
import { GoalAlertsService } from './goal-alerts.service';

@Injectable()
export class GoalAlertsScheduler {
  private readonly logger = new Logger(GoalAlertsScheduler.name);

  constructor(
    @InjectRepository(Goal)
    private readonly goalRepository: Repository<Goal>,
    private readonly alertsService: GoalAlertsService,
  ) {}

  /** Once a day; each member's quiet hours and digest decide when it reaches them. */
  @Cron(CronExpression.EVERY_DAY_AT_9AM)
  async checkAll(): Promise<void> {
    // A past version is a copy and a demo is sample data: nobody saves toward those goals.
    const rows = await this.goalRepository
      .createQueryBuilder('goal')
      .innerJoin('goal.workspace', 'workspace')
      .select('DISTINCT goal.workspace_id', 'workspaceId')
      .where('goal.target_date IS NOT NULL')
      .andWhere('goal.completed_at IS NULL')
      .andWhere('workspace.kind = :kind', { kind: WorkspaceKind.STANDARD })
      .andWhere('workspace.demo_of_user_id IS NULL')
      .getRawMany<{ workspaceId: string }>();
    for (const { workspaceId } of rows) {
      try {
        await this.alertsService.checkWorkspace(workspaceId);
      } catch (error) {
        this.logger.error(
          `Goal alerts failed for workspace ${workspaceId}`,
          error instanceof Error ? error.stack : undefined,
        );
      }
    }
  }

  /** New terms or no goal at all: the old message is wrong now, and the next sweep judges afresh. */
  @OnEvent('goal.changed')
  async onGoalChanged({ workspaceId, goalId }: GoalChangedEvent): Promise<void> {
    try {
      await this.alertsService.retire(workspaceId, goalId);
    } catch (error) {
      this.logger.error(
        `Could not take back the alert about goal ${goalId}`,
        error instanceof Error ? error.stack : undefined,
      );
    }
  }
}
