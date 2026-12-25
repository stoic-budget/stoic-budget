import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { NotificationCategory, NotificationType } from '../../entities/notification.entity';
import { NotificationPreference } from '../../entities/notification-preference.entity';
import { User } from '../../entities/user.entity';
import { WorkspaceKind } from '../../entities/workspace.entity';
import { WorkspaceMember } from '../../entities/workspace-member.entity';
import { WhatChangedService } from '../categories/what-changed.service';
import { DashboardService } from '../dashboard/dashboard.service';
import type { NotificationParams } from '../notifications/notification-params';
import { NotificationsService } from '../notifications/notifications.service';
import { PayPeriodService, type ResolvedPayPeriod } from '../pay-period/pay-period.service';
import { isCalendar } from '../pay-period/pay-period-dates';
import { isRecapDue, isSendHour, periodDays, recapPeriod } from './recap-schedule';

const CHANGES_SHOWN = 3;

/** What a recap says, or why there is none. */
type Recap =
  | { skip: 'empty' | 'unrated' }
  | { params: NotificationParams; key: 'monthly.recap' | 'monthly.recap.plain' };

/** The opt-in recap of a month that has ended, sent once per person and workspace. */
@Injectable()
export class MonthlyRecapService {
  private readonly logger = new Logger(MonthlyRecapService.name);

  constructor(
    @InjectRepository(NotificationPreference)
    private readonly preferences: Repository<NotificationPreference>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(WorkspaceMember) private readonly members: Repository<WorkspaceMember>,
    private readonly dashboard: DashboardService,
    private readonly whatChanged: WhatChangedService,
    private readonly notifications: NotificationsService,
    private readonly payPeriods: PayPeriodService,
  ) {}

  /** Sends every recap that is due at `now`; returns how many went out. */
  async sendDue(now = new Date()): Promise<number> {
    // Asked for: any channel switched on for the recap (the settings page saves every
    // event's row, switched off ones included, so the key alone says nothing).
    const asked = await this.preferences
      .createQueryBuilder('preference')
      .where(
        `EXISTS (
          SELECT 1 FROM jsonb_each_text(preference.channels -> 'monthlyRecap') channel
          WHERE channel.value = 'true'
        )`,
      )
      .getMany();
    let sent = 0;
    for (const preference of asked) {
      try {
        sent += await this.sendTo(preference, now);
      } catch (error) {
        this.logger.error(
          `Monthly recap failed for user ${preference.userId}`,
          error instanceof Error ? error.stack : undefined,
        );
      }
    }
    return sent;
  }

  private async sendTo(preference: NotificationPreference, now: Date): Promise<number> {
    const user = await this.recipientAt(preference.userId, now);
    if (!user) return 0;
    const memberships = await this.members
      .createQueryBuilder('member')
      .innerJoinAndSelect('member.workspace', 'workspace')
      .where('member.user_id = :userId', { userId: user.id })
      .andWhere('workspace.kind = :kind', { kind: WorkspaceKind.STANDARD })
      .andWhere('workspace.demo_of_user_id IS NULL')
      .getMany();

    let sent = 0;
    for (const member of memberships) {
      const workspaceId = member.workspaceId;
      // Each workspace's own month: one starting on payday ends on another day than the 31st.
      const payPeriod = await this.payPeriods.contextFor(workspaceId);
      const period = recapPeriod(user.timeZone, now, payPeriod);
      if (!(period && isRecapDue(preference.recapSent, workspaceId, period))) continue;
      const recap = await this.compose(user, member, period, payPeriod);
      if ('skip' in recap) {
        // A month with nothing counted is skipped for good; one waiting on a rate is tried again.
        if (recap.skip === 'empty') await this.claim(preference, workspaceId, period);
        continue;
      }
      // Claim the month before sending, so two sweeps at once cannot both send it.
      if (!(await this.claim(preference, workspaceId, period))) continue;
      let created: unknown;
      try {
        created = await this.notifications.create({
          recipientId: user.id,
          workspaceId,
          type: NotificationType.MONTHLY_RECAP,
          category: NotificationCategory.WORKSPACE_ACTIVITY,
          messageKey: recap.key,
          messageParams: recap.params,
          entityType: 'workspace',
          entityId: workspaceId,
          meta: { period },
        });
      } catch (error) {
        await this.release(preference, workspaceId);
        throw error;
      }
      // Every channel off is an answer too: it stays claimed until next month.
      if (created) sent += 1;
    }
    return sent;
  }

  /** Who to send to; null before 9:00 their time, when no workspace's recap is due yet. */
  private async recipientAt(userId: string, now: Date): Promise<User | null> {
    const user = await this.users.findOne({ where: { id: userId } });
    return user && isSendHour(user.timeZone, now) ? user : null;
  }

  private async compose(
    user: User,
    member: WorkspaceMember,
    period: string,
    payPeriod: ResolvedPayPeriod,
  ): Promise<Recap> {
    const { start, end } = periodDays(period, payPeriod);
    const workspaceId = member.workspaceId;
    const dashboard = await this.dashboard.getDashboard(
      user.id,
      workspaceId,
      'month',
      `${period}-15`,
      member.id,
    );
    const { income30d, expense30d, netFlow30d, currency } = dashboard.snapshot;
    if (income30d === null || expense30d === null || netFlow30d === null) {
      return { skip: 'unrated' };
    }
    if (income30d === 0 && expense30d === 0) return { skip: 'empty' };

    const money = (amount: number) => ({ kind: 'money' as const, amount, currency });
    const changed = await this.whatChanged.whatChanged(workspaceId, member.id);
    // Its "last full month" is the month recapped, within the first week of the next; it counts
    // calendar months, so a workspace month starting on another day gets none.
    const changes =
      changed.month === period && isCalendar(payPeriod)
        ? [...changed.up, ...changed.down]
            .sort((a, b) => Math.abs(b.amount - b.usual) - Math.abs(a.amount - a.usual))
            .slice(0, CHANGES_SHOWN)
            .map(item => ({ name: item.name, amount: item.amount, currency: changed.currency }))
        : [];
    const params: NotificationParams = {
      month: { kind: 'taxPeriod', start, end },
      income: money(income30d),
      spent: money(expense30d),
      net: money(netFlow30d),
      waiting: dashboard.dataHealth.statementsPendingReview,
      ...(changes.length > 0 ? { changes: { kind: 'charges', items: changes } } : {}),
    };
    return { params, key: changes.length > 0 ? 'monthly.recap' : 'monthly.recap.plain' };
  }

  /** Writes this workspace's month alone; false when another sweep already has. */
  private async claim(
    preference: NotificationPreference,
    workspaceId: string,
    period: string,
  ): Promise<boolean> {
    const result = await this.preferences
      .createQueryBuilder()
      .update()
      .set({
        recapSent: () =>
          `jsonb_set(recap_sent, ARRAY[:workspaceId]::text[], to_jsonb(:period::text))`,
      })
      .where('id = :id', { id: preference.id })
      .andWhere('recap_sent ->> :workspaceId IS DISTINCT FROM :period')
      .setParameters({ workspaceId, period })
      .execute();
    if (!result.affected) return false;
    preference.recapSent = { ...preference.recapSent, [workspaceId]: period };
    return true;
  }

  private async release(preference: NotificationPreference, workspaceId: string): Promise<void> {
    await this.preferences
      .createQueryBuilder()
      .update()
      .set({ recapSent: () => `recap_sent - :workspaceId` })
      .where('id = :id', { id: preference.id })
      .setParameters({ workspaceId })
      .execute();
    const { [workspaceId]: _released, ...rest } = preference.recapSent;
    preference.recapSent = rest;
  }
}
