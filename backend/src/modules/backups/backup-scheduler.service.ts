import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { STANDARD_WORKSPACE } from '../../common/workspaces/version-workspaces';
import { BackupConfiguration, BackupRunTrigger, Workspace } from '../../entities';
import {
  NotificationCategory,
  NotificationSeverity,
  NotificationType,
} from '../../entities/notification.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { BackupsService } from './backups.service';

@Injectable()
export class BackupSchedulerService {
  private readonly logger = new Logger(BackupSchedulerService.name);
  private readonly claimedSlots = new Set<string>();

  constructor(
    @InjectRepository(BackupConfiguration)
    private readonly configurationRepository: Repository<BackupConfiguration>,
    @InjectRepository(Workspace)
    private readonly workspaceRepository: Repository<Workspace>,
    private readonly backupsService: BackupsService,
    private readonly notificationsService: NotificationsService,
  ) {}

  @Cron('* * * * *')
  async scheduledTick(): Promise<void> {
    const now = new Date();
    await this.backupsService
      .failAbandonedRuns(now)
      .catch(error => this.logger.warn(`Abandoned runs not closed: ${String(error)}`));
    await this.runDueBackups(now);
  }

  async runDueBackups(now: Date): Promise<void> {
    // A past version runs nothing on its own: its copied backup settings stay inert.
    const configurations = await this.configurationRepository.find({
      where: { workspace: STANDARD_WORKSPACE },
    });
    for (const configuration of configurations) {
      if (!configuration.enabled) continue;
      const localSlot = this.localSlot(now, configuration.timeZone);
      if (`${localSlot.hour}:${localSlot.minute}` !== configuration.dailyTime) continue;

      const slotKey = `${configuration.id}:${localSlot.date}:${configuration.dailyTime}`;
      if (this.claimedSlots.has(slotKey)) continue;
      this.claimedSlots.add(slotKey);

      // A failed lookup or run is logged and the loop goes on: each
      // configuration's minute comes once a night.
      let workspace: Workspace | null = null;
      try {
        workspace = await this.workspaceRepository.findOne({
          where: { id: configuration.workspaceId },
        });
        if (workspace) {
          await this.backupsService.runConfiguration(
            workspace,
            configuration,
            BackupRunTrigger.SCHEDULED,
          );
        }
      } catch (error) {
        this.logger.error(
          `Scheduled backup failed for workspace ${configuration.workspaceId}`,
          error instanceof Error ? error.stack : undefined,
        );
        if (workspace) await this.tellOwner(workspace);
      }
    }
  }

  /**
   * Nobody watches a nightly backup: a failed one is told to the owner, who
   * alone manages backups, or the workspace goes on without one unnoticed (#639).
   */
  private async tellOwner(workspace: Workspace): Promise<void> {
    if (!workspace.ownerId) return;
    await this.notificationsService
      .create({
        recipientId: workspace.ownerId,
        workspaceId: workspace.id,
        type: NotificationType.BACKUP_FAILED,
        category: NotificationCategory.SYSTEM,
        severity: NotificationSeverity.ERROR,
        messageKey: 'backup.failed',
        messageParams: { workspace: workspace.name },
        entityType: 'workspace',
        entityId: workspace.id,
      })
      .catch(error => this.logger.warn(`Backup failure not told: ${String(error)}`));
  }

  private localSlot(now: Date, timeZone: string): { date: string; hour: string; minute: string } {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
    const value = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find(part => part.type === type)?.value || '';
    return {
      date: `${value('year')}-${value('month')}-${value('day')}`,
      hour: value('hour'),
      minute: value('minute'),
    };
  }
}
