import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { CustomTable } from '../../entities/custom-table.entity';
import { WorkspaceKind } from '../../entities/workspace.entity';
import type { WorkspaceUpdatedEvent } from '../notifications/events/notification-events';
import { CustomTableMixedMoneyService } from './custom-table-mixed-money.service';
import { CustomTablesCacheService } from './custom-tables-cache.service';
import { FormulaRecalcService } from './formula-recalc.service';

/**
 * Table-wide formula cells over money in several currencies hold the day's
 * rate (#648). Reads never write, so they are brought up to date here: once
 * a day, and when a workspace changes its currency. Only tables whose last
 * recalc stamped them as mixed, only standard workspaces (a past version is
 * read-only), and the recalc is rate-only: no row counts as edited.
 */
@Injectable()
export class CustomTableRateRecalcScheduler {
  private readonly logger = new Logger(CustomTableRateRecalcScheduler.name);

  constructor(
    @InjectRepository(CustomTable)
    private readonly tables: Repository<CustomTable>,
    private readonly recalc: FormulaRecalcService,
    private readonly mixedMoney: CustomTableMixedMoneyService,
    private readonly cache: CustomTablesCacheService,
  ) {}

  /** Just after midnight UTC, the day the stamps are kept in. */
  @Cron('20 0 * * *', { timeZone: 'UTC' })
  async recalcStaleTables(workspaceId?: string): Promise<void> {
    const rows: Array<{ id: string; workspaceId: string }> = await this.tables.query(
      `SELECT t.id, t.workspace_id AS "workspaceId"
         FROM custom_tables t
         JOIN workspaces w ON w.id = t.workspace_id
        WHERE w.kind = $1 AND t.view_settings -> 'convertedAt' ->> 'mixed' = 'true'
          ${workspaceId ? 'AND t.workspace_id = $2' : ''}`,
      workspaceId ? [WorkspaceKind.STANDARD, workspaceId] : [WorkspaceKind.STANDARD],
    );
    for (const table of rows) {
      // One table's failure must not stop the others'.
      try {
        const check = await this.mixedMoney.conversionStale(table.id);
        if (!check?.stale) continue;
        await this.recalc.recalcTable(table.id, { rateOnly: true });
        await this.cache.bumpRows(table.workspaceId, table.id);
        await this.cache.bumpTable(table.workspaceId, table.id);
      } catch (error) {
        this.logger.warn(`Rate recalc failed for table ${table.id}: ${String(error)}`);
      }
    }
  }

  @OnEvent('workspace.updated')
  async onWorkspaceUpdated(event: WorkspaceUpdatedEvent): Promise<void> {
    if (event.changedFields.includes('currency')) {
      await this.recalcStaleTables(event.workspaceId);
    }
  }
}
