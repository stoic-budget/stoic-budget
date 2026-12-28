import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, Repository } from 'typeorm';
import { clockToday } from '../../common/utils/workspace-clock.util';
import { Workspace, WorkspaceKind } from '../../entities/workspace.entity';
import {
  WorkspaceServiceSettings,
  WorkspaceServiceSettingsKey,
} from '../../entities/workspace-service-settings.entity';
import type {
  TaxDeadlineResolvedEvent,
  TaxDeadlineUpcomingEvent,
} from '../notifications/events/notification-events';
import { PublicHolidaysService } from '../reference-data/public-holidays.service';
import {
  TAX_DEADLINE_SOURCE,
  type TaxDeadline,
  type TaxDeadlineSource,
} from './tax-deadline-source';

/** Reminder points, in days before the due date; 0 = the day itself, -1 = overdue. */
const VAT_REMINDERS = [7, 1, -1];
const INCOME_TAX_REMINDERS = [30, 7, 1];
const SENT_KEYS_KEPT = 60;

interface ReminderState {
  sent: string[];
  filedElsewhere: string[];
}

function returnKey(item: { kind: string; periodEnd: string }): string {
  return `${item.kind}:${item.periodEnd}`;
}

/**
 * What tax returns are coming up for a workspace, and the daily sweep that
 * reminds its members.
 *
 * The returns and their due dates come from a `TAX_DEADLINE_SOURCE` when an
 * edition provides one; the open-source build has none, so its list is empty
 * and nothing is swept. "Done" means filed or finalized here, or marked as
 * filed elsewhere.
 */
@Injectable()
export class TaxDeadlinesService {
  private readonly logger = new Logger(TaxDeadlinesService.name);

  constructor(
    @InjectRepository(Workspace)
    private readonly workspaceRepository: Repository<Workspace>,
    @InjectRepository(WorkspaceServiceSettings)
    private readonly settingsRepository: Repository<WorkspaceServiceSettings>,
    private readonly eventEmitter: EventEmitter2,
    private readonly publicHolidaysService: PublicHolidaysService,
    @Optional()
    @Inject(TAX_DEADLINE_SOURCE)
    private readonly source?: TaxDeadlineSource,
  ) {}

  /** Whether this build knows any deadline at all; without a source the list is always empty. */
  get available(): boolean {
    return Boolean(this.source);
  }

  /** `today` is the workspace's own day: a sweep at 07:00 UTC is still the day before in Honolulu. */
  async getUpcoming(workspaceId: string, today?: string): Promise<TaxDeadline[]> {
    const day = today ?? (await clockToday(this.workspaceRepository, workspaceId));
    const workspace = await this.workspaceRepository.findOne({
      where: { id: workspaceId },
      relations: { taxJurisdiction: true },
    });
    const country = workspace?.taxJurisdiction?.code;
    if (!(this.source && workspace && country)) {
      return [];
    }
    const elsewhere = new Set((await this.reminderState(workspaceId)).filedElsewhere);
    // Due dates around today fall in these years; a deadline on a holiday moves past it.
    const thisYear = Number(day.slice(0, 4));
    const holidays = await this.publicHolidaysService.holidaysFor(country, [
      thisYear - 1,
      thisYear,
      thisYear + 1,
    ]);
    return (await this.source.deadlinesFor(workspace, country, day, holidays))
      .map(item => {
        const filedElsewhere = elsewhere.has(returnKey(item));
        return { ...item, filedElsewhere, done: item.done || filedElsewhere };
      })
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }

  /**
   * Marks a return as filed outside Seneca, or takes the mark back. It stops
   * the reminders and the banner without locking anything: the rows were not
   * filed from here, so nothing here is frozen.
   */
  async setFiledElsewhere(
    workspaceId: string,
    kind: TaxDeadline['kind'],
    periodEnd: string,
    filed: boolean,
  ): Promise<void> {
    const row = await this.settingsRepository.findOne({
      where: { workspaceId, key: WorkspaceServiceSettingsKey.TAX_REMINDERS },
    });
    const state = {
      sent: [],
      filedElsewhere: [],
      ...((row?.config ?? {}) as Partial<ReminderState>),
    };
    const key = returnKey({ kind, periodEnd });
    const marked = new Set(state.filedElsewhere);
    if (filed) {
      marked.add(key);
    } else {
      marked.delete(key);
    }
    await this.settingsRepository.save({
      ...(row ?? {}),
      workspaceId,
      key: WorkspaceServiceSettingsKey.TAX_REMINDERS,
      config: { ...state, filedElsewhere: [...marked].slice(-SENT_KEYS_KEPT) },
    });
    if (filed) {
      this.eventEmitter.emit('tax.deadline.resolved', {
        workspaceId,
        kind,
        periodEnd,
      } satisfies TaxDeadlineResolvedEvent);
    }
  }

  private async reminderState(workspaceId: string): Promise<ReminderState> {
    const row = await this.settingsRepository.findOne({
      where: { workspaceId, key: WorkspaceServiceSettingsKey.TAX_REMINDERS },
    });
    const config = (row?.config ?? {}) as Partial<ReminderState>;
    return { sent: config.sent ?? [], filedElsewhere: config.filedElsewhere ?? [] };
  }

  /**
   * Sends each reminder once: a week and a day before a VAT return is due and
   * the day after it was missed; a month, a week and a day before any other
   * return. The keys sent are kept per workspace, so re-running the sweep
   * the same day sends nothing new.
   */
  async remindWorkspace(workspaceId: string, today?: string): Promise<number> {
    const deadlines = (await this.getUpcoming(workspaceId, today)).filter(item => !item.done);
    if (deadlines.length === 0) {
      return 0;
    }

    const row = await this.settingsRepository.findOne({
      where: { workspaceId, key: WorkspaceServiceSettingsKey.TAX_REMINDERS },
    });
    const config = (row?.config ?? {}) as Partial<ReminderState>;
    const sent = new Set<string>(config.sent ?? []);
    const newlySent: string[] = [];

    for (const deadline of deadlines) {
      const points = deadline.kind === 'vat_return' ? VAT_REMINDERS : INCOME_TAX_REMINDERS;
      // The nearest reminder point already reached; earlier ones are not sent
      // late on top of it.
      const point = points.filter(days => deadline.daysLeft <= days).sort((a, b) => a - b)[0];
      if (point === undefined || (point === -1 && deadline.daysLeft < -7)) {
        continue;
      }
      const key = `${deadline.kind}:${deadline.periodEnd}:${point}`;
      if (sent.has(key)) {
        continue;
      }
      this.eventEmitter.emit('tax.deadline.upcoming', {
        workspaceId,
        kind: deadline.kind,
        periodStart: deadline.periodStart,
        periodEnd: deadline.periodEnd,
        dueDate: deadline.dueDate,
        daysLeft: deadline.daysLeft,
        returnName: deadline.returnName,
      } satisfies TaxDeadlineUpcomingEvent);
      sent.add(key);
      newlySent.push(key);
    }

    if (newlySent.length > 0) {
      await this.settingsRepository.save({
        ...(row ?? {}),
        workspaceId,
        key: WorkspaceServiceSettingsKey.TAX_REMINDERS,
        config: { ...config, sent: [...sent].slice(-SENT_KEYS_KEPT) },
      });
    }
    return newlySent.length;
  }

  @Cron(CronExpression.EVERY_DAY_AT_7AM)
  async remindAll(): Promise<void> {
    if (!this.source) {
      return;
    }
    // A past version is a copy, not a workspace anyone files from.
    const workspaces = await this.workspaceRepository.find({
      where: { taxJurisdictionId: Not(IsNull()), kind: WorkspaceKind.STANDARD },
      select: {
        id: true,
      },
    });
    for (const workspace of workspaces) {
      try {
        await this.remindWorkspace(workspace.id);
      } catch (error) {
        // One workspace failing must not cost every other one its reminder.
        this.logger.error(
          `Tax deadline reminder failed for workspace ${workspace.id}: ${(error as Error).message}`,
        );
      }
    }
  }
}
