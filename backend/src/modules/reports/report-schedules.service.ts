import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import * as fs from 'fs';
import nodemailer from 'nodemailer';
import { In, LessThanOrEqual, type Repository } from 'typeorm';
import { workspaceRoleAllows } from '../../common/authz/workspace-permissions';
import { toEnum } from '../../common/effect/to-enum';
import { Permission } from '../../common/enums/permissions.enum';
import { appError } from '../../common/errors/app-error';
import {
  resolveTimeZone,
  zonedParts,
  zonedTime,
} from '../../common/utils/workspace-time-zone.util';
import { STANDARD_WORKSPACE } from '../../common/workspaces/version-workspaces';
import type { CreateReportScheduleBody, GenerateReportBody } from '../../contracts';
import { formatDay } from '../../contracts/money/day';
import { ReportSchedule, ReportScheduleCadence } from '../../entities/report-schedule.entity';
import { User } from '../../entities/user.entity';
import { WorkspaceMember } from '../../entities/workspace-member.entity';
import {
  ApplicationSettingsService,
  smtpConnectTarget,
} from '../application-settings/application-settings.service';
import { USER_TIME_ZONE_CHANGED, type UserTimeZoneChanged } from '../users/user-events';
import { renderTemplateLabels, templateTitle } from './report-template.translations';
import { ReportsService } from './reports.service';
import { rezonedRun, SEND_HOUR } from './schedule-rezone';

/** Inclusive [from, to] ISO dates for the last completed period. */
export interface SchedulePeriod {
  dateFrom: string;
  dateTo: string;
}

function toIsoDate(date: Date): string {
  return formatDay(date);
}

/** A schedule with the zone it is sent in, so the list can say whose 06:00 it is (#1394). */
export type ZonedSchedule = ReportSchedule & { timeZone: string };

@Injectable()
export class ReportSchedulesService {
  private readonly logger = new Logger(ReportSchedulesService.name);

  constructor(
    @InjectRepository(ReportSchedule)
    private readonly scheduleRepository: Repository<ReportSchedule>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly reportsService: ReportsService,
    private readonly applicationSettings: ApplicationSettingsService,
    @InjectRepository(WorkspaceMember)
    private readonly workspaceMemberRepository: Repository<WorkspaceMember>,
  ) {}

  /**
   * The period a run should cover: the last *completed* day, week or month.
   * Running on the 1st therefore reports the whole previous month, never a
   * partial current one.
   */
  resolvePeriod(cadence: ReportScheduleCadence, now: Date, timeZone = 'UTC'): SchedulePeriod {
    const local = zonedParts(now, resolveTimeZone(timeZone));
    const today = new Date(Date.UTC(local.year, local.month, local.day));

    if (cadence === ReportScheduleCadence.DAILY) {
      const yesterday = new Date(today);
      yesterday.setUTCDate(yesterday.getUTCDate() - 1);
      return { dateFrom: toIsoDate(yesterday), dateTo: toIsoDate(yesterday) };
    }

    if (cadence === ReportScheduleCadence.WEEKLY) {
      const mondayThisWeek = new Date(today);
      mondayThisWeek.setUTCDate(today.getUTCDate() - ((today.getUTCDay() + 6) % 7));
      const start = new Date(mondayThisWeek);
      start.setUTCDate(start.getUTCDate() - 7);
      const end = new Date(mondayThisWeek);
      end.setUTCDate(end.getUTCDate() - 1);
      return { dateFrom: toIsoDate(start), dateTo: toIsoDate(end) };
    }

    const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1));
    // Day 0 of the current month is the last day of the previous one.
    const end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0));
    return { dateFrom: toIsoDate(start), dateTo: toIsoDate(end) };
  }

  /**
   * The next 06:00 on the owner's clock for the given cadence.
   *
   * Stored as an instant, so a report lands at breakfast wherever the reader
   * is rather than at whatever hour 06:00 UTC happens to be there — and keeps
   * landing at breakfast across a daylight-saving change.
   */
  computeNextRunAt(cadence: ReportScheduleCadence, from: Date, timeZone = 'UTC'): Date {
    const zone = resolveTimeZone(timeZone);
    const local = zonedParts(from, zone);
    const at = (dayOffset: number): Date =>
      zonedTime(local.year, local.month, local.day + dayOffset, SEND_HOUR, zone);

    if (cadence === ReportScheduleCadence.DAILY) {
      const today = at(0);
      return today > from ? today : at(1);
    }

    if (cadence === ReportScheduleCadence.WEEKLY) {
      // Monday on the owner's calendar, not on the server's.
      const weekday = new Date(Date.UTC(local.year, local.month, local.day)).getUTCDay();
      const daysUntilMonday = (8 - weekday) % 7;
      const monday = at(daysUntilMonday);
      return monday > from ? monday : at(daysUntilMonday + 7);
    }

    // On the 1st before 06:00, this morning's run is still ahead, as for daily and weekly.
    const thisMonth = zonedTime(local.year, local.month, 1, SEND_HOUR, zone);
    return thisMonth > from
      ? thisMonth
      : zonedTime(local.year, local.month + 1, 1, SEND_HOUR, zone);
  }

  async list(workspaceId: string): Promise<ZonedSchedule[]> {
    const schedules = await this.scheduleRepository.find({
      where: { workspaceId },
      order: { createdAt: 'DESC' },
    });
    // Each goes out in its creator's zone, which need not be the viewer's.
    const creators = [...new Set(schedules.map(schedule => schedule.userId))];
    const users = creators.length
      ? await this.userRepository.find({
          where: { id: In(creators) },
          select: { id: true, timeZone: true },
        })
      : [];
    const zones = new Map(users.map(user => [user.id, resolveTimeZone(user.timeZone)]));
    return schedules.map(schedule =>
      Object.assign(schedule, { timeZone: zones.get(schedule.userId) ?? 'UTC' }),
    );
  }

  async create(
    workspaceId: string,
    userId: string,
    dto: CreateReportScheduleBody,
  ): Promise<ZonedSchedule> {
    if (dto.recipients.length === 0) {
      throw new BadRequestException(appError('REPORT_RECIPIENT_REQUIRED'));
    }
    ReportsService.assertTemplateFormat(dto.templateId, dto.format);

    const now = new Date();
    const timeZone = await this.timeZoneOf(userId);
    const saved = await this.scheduleRepository.save(
      this.scheduleRepository.create({
        workspaceId,
        userId,
        templateId: dto.templateId,
        format: dto.format,
        cadence: toEnum(ReportScheduleCadence, dto.cadence),
        recipients: dto.recipients,
        walletIds: dto.walletIds ?? [],
        categoryIds: dto.categoryIds ?? [],
        groupBy: dto.groupBy ?? null,
        locale: dto.locale ?? null,
        isActive: true,
        nextRunAt: this.computeNextRunAt(toEnum(ReportScheduleCadence, dto.cadence), now, timeZone),
      }),
    );
    return Object.assign(saved, { timeZone });
  }

  async setActive(
    workspaceId: string,
    scheduleId: string,
    isActive: boolean,
  ): Promise<ZonedSchedule> {
    const schedule = await this.scheduleRepository.findOne({
      where: { id: scheduleId, workspaceId },
    });
    if (!schedule) {
      throw new NotFoundException(appError('SCHEDULE_NOT_FOUND'));
    }

    const timeZone = await this.timeZoneOf(schedule.userId);
    schedule.isActive = isActive;
    if (isActive) {
      // Resuming a long-paused schedule must not fire for every missed period.
      schedule.nextRunAt = this.computeNextRunAt(schedule.cadence, new Date(), timeZone);
    }
    return Object.assign(await this.scheduleRepository.save(schedule), { timeZone });
  }

  /**
   * A new profile zone moves the next run of that person's own active schedules to 06:00
   * there, so the list and "06:00 (zone)" agree before the next send (#1394). Only schedules
   * still ahead (a due one is sent first), in real workspaces they still belong to; each row
   * gets only its next run, and only while it still holds the value read here, so a pause or
   * a send in between is never written over.
   */
  @OnEvent(USER_TIME_ZONE_CHANGED)
  async rezone({ userId, previousTimeZone }: UserTimeZoneChanged, now = new Date()): Promise<void> {
    const schedules = await this.scheduleRepository
      .createQueryBuilder('schedule')
      .innerJoin('schedule.workspace', 'workspace')
      .innerJoin(
        WorkspaceMember,
        'member',
        'member.workspaceId = schedule.workspaceId AND member.userId = schedule.userId',
      )
      .select(['schedule.id', 'schedule.nextRunAt'])
      .where('schedule.userId = :userId', { userId })
      .andWhere('schedule.isActive = true AND schedule.nextRunAt > :now', { now })
      .andWhere('workspace.kind = :kind', { kind: STANDARD_WORKSPACE.kind })
      .getMany();
    if (schedules.length === 0) return;
    const timeZone = await this.timeZoneOf(userId);
    for (const { id, nextRunAt } of schedules) {
      const moved = rezonedRun(nextRunAt, previousTimeZone, timeZone, now);
      if (!moved) continue;
      await this.scheduleRepository.update(
        { id, userId, isActive: true, nextRunAt },
        { nextRunAt: moved },
      );
    }
  }

  async remove(workspaceId: string, scheduleId: string): Promise<void> {
    const result = await this.scheduleRepository.delete({ id: scheduleId, workspaceId });
    if (!result.affected) {
      throw new NotFoundException(appError('SCHEDULE_NOT_FOUND'));
    }
  }

  /**
   * Runs every schedule whose next_run_at has passed. Each one is isolated:
   * a failing schedule records its error and still advances, so one broken
   * recipient list cannot block the rest or spin forever.
   */
  async runDue(now = new Date()): Promise<{ ran: number; failed: number }> {
    // A past version keeps its copied schedules but never mails them.
    const due = await this.scheduleRepository.find({
      where: { isActive: true, nextRunAt: LessThanOrEqual(now), workspace: STANDARD_WORKSPACE },
    });

    let failed = 0;
    let ran = 0;
    for (const schedule of due) {
      if (!(await this.creatorMayStillExport(schedule))) {
        // Mailing on would hand the workspace's figures to someone it no longer trusts with them.
        schedule.isActive = false;
        schedule.lastError = 'Paused: whoever set this up can no longer export reports here';
        await this.scheduleRepository.save(schedule);
        continue;
      }
      ran += 1;
      const timeZone = await this.timeZoneOf(schedule.userId);
      try {
        await this.runSchedule(schedule, now, timeZone);
        schedule.lastError = null;
      } catch (error) {
        failed += 1;
        schedule.lastError = (error as Error).message.slice(0, 500);
        this.logger.error(
          `Scheduled report ${schedule.id} (${schedule.templateId}) failed`,
          error as Error,
        );
      }

      schedule.lastRunAt = now;
      schedule.nextRunAt = this.computeNextRunAt(schedule.cadence, now, timeZone);
      await this.scheduleRepository.save(schedule);
    }

    return { ran, failed };
  }

  /** The schedule's creator is still a member allowed to take the reports away. */
  private async creatorMayStillExport(schedule: ReportSchedule): Promise<boolean> {
    const membership = await this.workspaceMemberRepository.findOne({
      where: { workspaceId: schedule.workspaceId, userId: schedule.userId },
      select: {
        role: true,
        permissions: true,
      },
    });
    return workspaceRoleAllows(Permission.REPORT_EXPORT, membership?.role, membership?.permissions);
  }

  private async runSchedule(schedule: ReportSchedule, now: Date, timeZone: string): Promise<void> {
    const period = this.resolvePeriod(schedule.cadence, now, timeZone);

    const file = await this.reportsService.generateFromTemplate(
      schedule.workspaceId,
      schedule.userId,
      {
        templateId: schedule.templateId,
        dateFrom: period.dateFrom,
        dateTo: period.dateTo,
        // Stored from a CreateReportScheduleBody, checked against the same literals.
        format: schedule.format as GenerateReportBody['format'],
        walletIds: schedule.walletIds,
        categoryIds: schedule.categoryIds,
        groupBy: schedule.groupBy as 'day' | 'week' | 'month' | undefined,
        locale: (schedule.locale ?? undefined) as GenerateReportBody['locale'],
      },
    );

    await this.sendReportEmail(schedule, file.filePath, file.fileName, period);
  }

  /** The owner's time zone, or UTC when they never picked one. */
  private async timeZoneOf(userId: string): Promise<string> {
    const user = await this.userRepository.findOne({
      where: { id: userId },
      select: {
        id: true,
        timeZone: true,
      },
    });
    return resolveTimeZone(user?.timeZone);
  }

  private async sendReportEmail(
    schedule: ReportSchedule,
    filePath: string,
    fileName: string,
    period: SchedulePeriod,
  ): Promise<void> {
    const user = await this.userRepository.findOne({ where: { id: schedule.userId } });
    // The schedule's workspace sends its report, whatever the owner's home workspace is.
    const smtp = await this.applicationSettings.getSmtpSettings(schedule.workspaceId);

    if (smtp.source === 'disabled' || !(smtp.host && smtp.from)) {
      throw new Error('SMTP is not configured for this workspace');
    }

    const transporter = nodemailer.createTransport({
      ...(await smtpConnectTarget(smtp, smtp.host)),
      port: smtp.port,
      secure: smtp.secure,
      auth: smtp.user && smtp.pass ? { user: smtp.user, pass: smtp.pass } : undefined,
      connectionTimeout: smtp.timeoutMs,
      greetingTimeout: smtp.timeoutMs,
      socketTimeout: smtp.timeoutMs,
    });

    const locale = schedule.locale ?? user?.locale ?? undefined;
    const name = templateTitle(schedule.templateId, locale) ?? schedule.templateId;
    const subject = `${name}: ${period.dateFrom} — ${period.dateTo}`;

    await transporter.sendMail({
      from: smtp.from,
      to: schedule.recipients.join(', '),
      replyTo: smtp.replyTo || undefined,
      subject,
      text: `${name}\n${period.dateFrom} — ${period.dateTo}\n\n${
        renderTemplateLabels(locale).scheduledMailBody
      }`,
      // Читаем файл, а не отдаём поток: у потока ошибка чтения приходит
      // событием 'error', и без слушателя она роняет процесс целиком вместо
      // того, чтобы пометить расписание упавшим. Отчёты небольшие, чтения в
      // память достаточно.
      attachments: [{ filename: fileName, content: await fs.promises.readFile(filePath) }],
    });
  }
}
