import { Injectable, Logger, type OnApplicationBootstrap, Optional } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { CustomTable } from '../../entities/custom-table.entity';
import { WorkspaceKind } from '../../entities/workspace.entity';
import { MANUAL_RATE_SET, type ManualRateSetEvent } from '../exchange-rates/manual-rate.event';
import type { WorkspaceUpdatedEvent } from '../notifications/events/notification-events';
import { CustomTableMixedMoneyService } from './custom-table-mixed-money.service';
import { CustomTablesCacheService } from './custom-tables-cache.service';
import { FormulaRecalcService } from './formula-recalc.service';
import { RecalcLeaseService } from './recalc-lease.service';

const STARTUP_DELAY_MS = 60_000;
const JOB_LEASE = 'rate-recalc';
const JOB_LEASE_MS = 60 * 60_000;

/**
 * Table-wide formula cells over money in several currencies hold the day's
 * rate (#648). Reads never write, so they are brought up to date here: once
 * a day, shortly after startup, and when a workspace changes its currency.
 * Tables whose last recalc stamped them as mixed, and tables with formulas
 * not stamped yet (made before the stamp existed): those are checked once,
 * converted if their rows mix currencies, and stamped either way. Only
 * standard workspaces (a past version is read-only), and the recalc is
 * rate-only: no row counts as edited.
 */
@Injectable()
export class CustomTableRateRecalcScheduler implements OnApplicationBootstrap {
  private readonly logger = new Logger(CustomTableRateRecalcScheduler.name);

  constructor(
    @InjectRepository(CustomTable)
    private readonly tables: Repository<CustomTable>,
    private readonly recalc: FormulaRecalcService,
    private readonly mixedMoney: CustomTableMixedMoneyService,
    private readonly cache: CustomTablesCacheService,
    @Optional() private readonly lease?: RecalcLeaseService,
  ) {}

  /** A first run soon after startup, so tables from before an upgrade do not wait a day. */
  onApplicationBootstrap(): void {
    if (process.env.NODE_ENV === 'test') return;
    setTimeout(() => {
      this.recalcStaleTables().catch(error =>
        this.logger.warn(`Startup rate recalc failed: ${String(error)}`),
      );
    }, STARTUP_DELAY_MS).unref();
  }

  /**
   * Just after midnight UTC, the day the stamps are kept in. One instance at
   * a time (a lease in Redis, so several backends do not all run it, and no
   * pool connection is held while it runs); a workspace's own run after a
   * currency change has its own lease.
   */
  @Cron('20 0 * * *', { timeZone: 'UTC' })
  async recalcStaleTables(workspaceId?: string): Promise<void> {
    const key = workspaceId ? `${JOB_LEASE}:${workspaceId}` : JOB_LEASE;
    if (!this.lease) return this.recalcTables(workspaceId);
    await this.lease.run(key, { wait: false, ttlMs: JOB_LEASE_MS }, () =>
      this.recalcTables(workspaceId),
    );
  }

  /** `stampedToo`: also the tables recalculated today, for a rate that was not there then. */
  private async recalcTables(workspaceId?: string, stampedToo = false): Promise<void> {
    const rows: Array<{ id: string; workspaceId: string }> = await this.tables.query(
      `SELECT t.id, t.workspace_id AS "workspaceId"
         FROM custom_tables t
         JOIN workspaces w ON w.id = t.workspace_id
        WHERE w.kind = $1
          AND (t.view_settings -> 'convertedAt' ->> 'mixed' = 'true'
               OR (t.view_settings -> 'convertedAt' IS NULL
                   AND EXISTS (SELECT 1 FROM custom_table_columns c
                                WHERE c.table_id = t.id AND c.type = 'formula')))
          ${workspaceId ? 'AND t.workspace_id = $2' : ''}`,
      workspaceId ? [WorkspaceKind.STANDARD, workspaceId] : [WorkspaceKind.STANDARD],
    );
    for (const table of rows) {
      // One table's failure must not stop the others'.
      try {
        const check = await this.mixedMoney.conversionStale(table.id);
        if (!check) {
          // Formulas, but none over money to convert: stamped, so not checked again.
          await this.tables.query(
            `UPDATE custom_tables SET view_settings = jsonb_set(COALESCE(view_settings, '{}'::jsonb), '{convertedAt}', $1::jsonb)
             WHERE id = $2`,
            [JSON.stringify({ mixed: false }), table.id],
          );
          continue;
        }
        if (!(check.stale || stampedToo)) continue;
        await this.recalc.recalcTable(table.id, { rateOnly: true });
        await this.cache.bumpRows(table.workspaceId, table.id);
        await this.cache.bumpTable(table.workspaceId, table.id);
      } catch (error) {
        this.logger.warn(`Rate recalc failed for table ${table.id}: ${String(error)}`);
      }
    }
  }

  /** A cell stored as null for want of a rate is stamped today, so staleness would skip it. */
  @OnEvent(MANUAL_RATE_SET)
  async onManualRateSet({ workspaceId }: ManualRateSetEvent): Promise<void> {
    await this.recalcTables(workspaceId, true);
  }

  @OnEvent('workspace.updated')
  async onWorkspaceUpdated(event: WorkspaceUpdatedEvent): Promise<void> {
    if (event.changedFields.includes('currency')) {
      await this.recalcStaleTables(event.workspaceId);
    }
  }
}
