import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { clockToday } from '../../common/utils/workspace-clock.util';
import { ActorType, AuditAction, EntityType } from '../../entities/audit-event.entity';
import { Category } from '../../entities/category.entity';
import { TaxFilingPeriod } from '../../entities/tax-jurisdiction.entity';
import { VatStatus, Workspace } from '../../entities/workspace.entity';
import {
  WorkspaceServiceSettings,
  WorkspaceServiceSettingsKey,
} from '../../entities/workspace-service-settings.entity';
import { AuditService } from '../audit/audit.service';
import { TaxAssignmentService } from './tax-assignment.service';
import { taxPaymentsCategoryId } from './tax-payments-category';
import { VAT_DEADLINE_RULES } from './vat-deadlines';
import { historyAfterSwitch } from './vat-status-history';

export interface VatFilingSettings {
  /** How often the workspace files; the jurisdiction's usual frequency until chosen. */
  frequency: TaxFilingPeriod | null;
  /** Whether that frequency was chosen, rather than taken from the jurisdiction. */
  isDefault: boolean;
  /** A standing extension is held (Germany's Dauerfristverlängerung). */
  extension: boolean;
  /** The extension the country offers, if any; NULL hides the switch. */
  extensionName: string | null;
  /** Whether deadlines for this country were verified, so reminders can be sent. */
  deadlinesKnown: boolean;
  /** The frequencies the verified rule covers. */
  knownFrequencies: TaxFilingPeriod[];
}

export interface TaxReserveSettings {
  /** Share of income to set aside for income tax, 0–100. NULL means off. */
  percent: number | null;
  /** Expense category tax payments are booked to; they are what the reserve is paid from. */
  paymentsCategoryId: string | null;
}

/**
 * A workspace's own tax switches: whether it charges VAT, and how much of its
 * income it sets aside for tax. Changing the VAT status re-assesses the rows
 * not on a filed return from the day it applies (every such row when no day is
 * given), so the figures follow the switch at once.
 */
@Injectable()
export class WorkspaceTaxSettingsService {
  private readonly logger = new Logger(WorkspaceTaxSettingsService.name);

  constructor(
    @InjectRepository(Workspace)
    private readonly workspaceRepository: Repository<Workspace>,
    @InjectRepository(WorkspaceServiceSettings)
    private readonly settingsRepository: Repository<WorkspaceServiceSettings>,
    @InjectRepository(Category)
    private readonly categoryRepository: Repository<Category>,
    private readonly taxAssignmentService: TaxAssignmentService,
    private readonly auditService: AuditService,
  ) {}

  async getVatStatus(workspaceId: string): Promise<VatStatus> {
    const workspace = await this.workspaceRepository.findOne({
      where: { id: workspaceId },
      select: { id: true, vatStatus: true },
    });
    if (!workspace) {
      throw new NotFoundException(appError('WORKSPACE_NOT_FOUND'));
    }
    return workspace.vatStatus;
  }

  async setVatStatus(
    workspaceId: string,
    status: VatStatus,
    userId?: string,
    effectiveFrom?: string | null,
  ): Promise<{ vatStatus: VatStatus; reassessed: number }> {
    const workspace = await this.workspaceRepository.findOne({
      where: { id: workspaceId },
      select: { id: true, vatStatus: true, vatStatusHistory: true },
    });
    if (!workspace) {
      throw new NotFoundException(appError('WORKSPACE_NOT_FOUND'));
    }
    // The status switches now: a day still to come would apply it early to today's rows.
    if (
      effectiveFrom &&
      effectiveFrom > (await clockToday(this.workspaceRepository, workspaceId))
    ) {
      throw new BadRequestException(appError('REQUEST_INVALID'));
    }
    const previous = workspace.vatStatus;
    if (previous === status) {
      return { vatStatus: status, reassessed: 0 };
    }

    // From a date, rows before it keep the status they had; without one the
    // status covers every row not on a filed return.
    const vatStatusHistory = historyAfterSwitch(workspace, effectiveFrom);
    await this.workspaceRepository.update(
      { id: workspaceId },
      { vatStatus: status, vatStatusHistory },
    );
    const reassessed = await this.taxAssignmentService.reassess(
      workspaceId,
      effectiveFrom ? { from: effectiveFrom } : {},
    );

    try {
      await this.auditService.createEvent({
        workspaceId,
        actorType: ActorType.USER,
        actorId: userId ?? null,
        entityType: EntityType.WORKSPACE,
        entityId: workspaceId,
        action: AuditAction.UPDATE,
        diff: {
          before: { vatStatus: previous, vatStatusHistory: workspace.vatStatusHistory },
          after: { vatStatus: status, vatStatusHistory },
        },
        meta: { reassessed, effectiveFrom: effectiveFrom ?? null },
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Audit event failed for workspace ${workspaceId} VAT status: ${message}`);
    }

    return { vatStatus: status, reassessed };
  }

  async getVatFiling(workspaceId: string): Promise<VatFilingSettings> {
    const [row, workspace] = await Promise.all([
      this.settingsRepository.findOne({
        where: { workspaceId, key: WorkspaceServiceSettingsKey.VAT_FILING },
      }),
      this.workspaceRepository.findOne({
        where: { id: workspaceId },
        relations: { taxJurisdiction: true },
      }),
    ]);
    const config = (row?.config ?? {}) as { frequency?: TaxFilingPeriod; extension?: boolean };
    const chosen = Object.values(TaxFilingPeriod).includes(config.frequency as TaxFilingPeriod)
      ? (config.frequency as TaxFilingPeriod)
      : null;
    const rule = workspace?.taxJurisdiction
      ? VAT_DEADLINE_RULES[workspace.taxJurisdiction.code.toUpperCase()]
      : undefined;
    return {
      frequency: chosen ?? workspace?.taxJurisdiction?.filingPeriod ?? null,
      isDefault: chosen === null,
      extension: config.extension === true && Boolean(rule?.extension),
      extensionName: rule?.extension?.name ?? null,
      deadlinesKnown: Boolean(rule),
      knownFrequencies: rule ? (Object.keys(rule.frequencies) as TaxFilingPeriod[]) : [],
    };
  }

  async setVatFiling(
    workspaceId: string,
    settings: { frequency: TaxFilingPeriod | null; extension: boolean },
    userId?: string,
  ): Promise<VatFilingSettings> {
    const existing = await this.settingsRepository.findOne({
      where: { workspaceId, key: WorkspaceServiceSettingsKey.VAT_FILING },
    });
    await this.settingsRepository.save({
      ...(existing ?? {}),
      workspaceId,
      key: WorkspaceServiceSettingsKey.VAT_FILING,
      config: { frequency: settings.frequency, extension: settings.extension },
      updatedByUserId: userId ?? null,
    });
    return this.getVatFiling(workspaceId);
  }

  async getReserveSettings(workspaceId: string): Promise<TaxReserveSettings> {
    const row = await this.settingsRepository.findOne({
      where: { workspaceId, key: WorkspaceServiceSettingsKey.TAX_RESERVE },
    });
    const config = (row?.config ?? {}) as Partial<TaxReserveSettings>;
    const percent = typeof config.percent === 'number' ? config.percent : null;
    // Until the user picks one, payments are read from the seeded "Taxes" category.
    const paymentsCategoryId =
      config.paymentsCategoryId !== undefined
        ? config.paymentsCategoryId
        : await taxPaymentsCategoryId(this.categoryRepository.manager, workspaceId);
    return { percent, paymentsCategoryId: paymentsCategoryId ?? null };
  }

  /** When the reserve was first set up: its settings row's birth, null if never saved. */
  async reserveSetUpOn(workspaceId: string): Promise<Date | null> {
    const row = await this.settingsRepository.findOne({
      where: { workspaceId, key: WorkspaceServiceSettingsKey.TAX_RESERVE },
      select: { id: true, createdAt: true },
    });
    return row?.createdAt ?? null;
  }

  async setReserveSettings(
    workspaceId: string,
    settings: TaxReserveSettings,
    userId?: string,
  ): Promise<TaxReserveSettings> {
    if (settings.percent !== null && !(settings.percent >= 0 && settings.percent <= 100)) {
      throw new BadRequestException(appError('TAX_SET_ASIDE_SHARE_INVALID'));
    }
    if (settings.paymentsCategoryId) {
      const owned = await this.categoryRepository.count({
        where: { id: settings.paymentsCategoryId, workspaceId },
      });
      if (!owned) {
        throw new BadRequestException(appError('TAX_PAYMENTS_CATEGORY_NOT_IN_WORKSPACE'));
      }
    }

    const existing = await this.settingsRepository.findOne({
      where: { workspaceId, key: WorkspaceServiceSettingsKey.TAX_RESERVE },
    });
    const config = { percent: settings.percent, paymentsCategoryId: settings.paymentsCategoryId };
    await this.settingsRepository.save({
      ...(existing ?? {}),
      workspaceId,
      key: WorkspaceServiceSettingsKey.TAX_RESERVE,
      config,
      updatedByUserId: userId ?? null,
    });
    // Rows in the tax payments category carry no VAT, so moving that category
    // moves rows in and out of assessment.
    const before = existing?.config as Partial<TaxReserveSettings> | undefined;
    const reassessed =
      before?.paymentsCategoryId !== settings.paymentsCategoryId
        ? await this.taxAssignmentService.reassess(workspaceId)
        : 0;
    await this.recordChange(
      workspaceId,
      userId,
      { before: { taxReserve: before ?? null }, after: { taxReserve: config } },
      { reassessed },
    );
    return this.getReserveSettings(workspaceId);
  }

  /** "Re-apply tax rules" by hand: the rows not on a filed return assessed again, and logged. */
  async reassess(workspaceId: string, from: string | null, userId?: string): Promise<number> {
    const reassessed = await this.taxAssignmentService.reassess(workspaceId, {
      from: from ?? undefined,
    });
    await this.recordChange(workspaceId, userId, null, { taxReassessed: reassessed, from });
    return reassessed;
  }

  /**
   * A tax setting's change in the audit log (#1391). Not undoable: these live in the
   * service settings, which a workspace rollback would not put back. Never fails the change.
   */
  private async recordChange(
    workspaceId: string,
    userId: string | undefined,
    diff: { before: Record<string, unknown>; after: Record<string, unknown> } | null,
    meta?: Record<string, unknown>,
  ): Promise<void> {
    try {
      await this.auditService.createEvent({
        workspaceId,
        actorType: ActorType.USER,
        actorId: userId ?? null,
        entityType: EntityType.WORKSPACE,
        entityId: workspaceId,
        action: AuditAction.UPDATE,
        diff,
        meta,
        isUndoable: false,
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Audit event failed for workspace ${workspaceId} tax settings: ${message}`);
    }
  }
}
