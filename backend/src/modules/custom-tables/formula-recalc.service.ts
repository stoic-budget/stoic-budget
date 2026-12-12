import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Queue } from 'bullmq';
import { Repository } from 'typeorm';
import {
  CustomTableColumn,
  CustomTableColumnType,
} from '../../entities/custom-table-column.entity';
import { CustomTableRow } from '../../entities/custom-table-row.entity';
import { CustomTableMixedMoneyService } from './custom-table-mixed-money.service';
import { tableToday } from './helpers/formula-context';
import { type FormulaColumnLike, TableEvaluator } from './helpers/table-evaluator';
import {
  CUSTOM_TABLE_RECALC_QUEUE,
  type CustomTableRecalcJob,
} from './queue/custom-table-recalc.queue';
import { RecalcLeaseService } from './recalc-lease.service';

type JsonObject = Record<string, unknown>;
type RecalcResult = { rows: number; updated: number };

/** Up to this many rows the recalc runs inside the request; beyond it goes to the queue. */
export const RECALC_SYNC_ROW_LIMIT = 5000;
const UPDATE_CHUNK = 500;
/** Waiting jobs within one bucket collapse into one run. */
const JOB_BUCKET_MS = 5000;
/** Longer than any recalc; it only matters when an instance dies holding the lease. */
const RECALC_LEASE_MS = 10 * 60_000;

const toRecord = (value: unknown): JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as JsonObject) : {};

export const formulaColumnsOf = (columns: CustomTableColumn[]): FormulaColumnLike[] =>
  columns
    .filter(
      col =>
        col.type === CustomTableColumnType.FORMULA && typeof col.config?.expression === 'string',
    )
    .map(col => ({ key: col.key, expression: col.config?.expression as string }));

/**
 * Writes formula values into `custom_table_rows.computed`. Runs after every
 * change to rows or columns; reads then merge `computed` into `data`, so
 * filters, sorting, totals and export all see the same numbers as the grid.
 */
@Injectable()
export class FormulaRecalcService {
  private readonly logger = new Logger(FormulaRecalcService.name);
  private readonly running = new Map<string, Promise<RecalcResult>>();
  private readonly queued = new Map<string, { rateOnly: boolean; run: Promise<RecalcResult> }>();

  constructor(
    @InjectRepository(CustomTableRow)
    private readonly rowRepository: Repository<CustomTableRow>,
    @InjectRepository(CustomTableColumn)
    private readonly columnRepository: Repository<CustomTableColumn>,
    @Optional()
    @InjectQueue(CUSTOM_TABLE_RECALC_QUEUE)
    private readonly queue?: Queue<CustomTableRecalcJob>,
    @Optional() private readonly mixedMoney?: CustomTableMixedMoneyService,
    @Optional() private readonly lease?: RecalcLeaseService,
  ) {}

  /** Recalculate now for small tables, otherwise enqueue; falls back to sync when Redis is down. */
  async scheduleRecalc(tableId: string, workspaceId: string): Promise<'sync' | 'queued'> {
    const count = await this.rowRepository.count({ where: { tableId } });
    if (count <= RECALC_SYNC_ROW_LIMIT || !this.queue) {
      await this.recalcTable(tableId);
      return 'sync';
    }
    try {
      let jobId = `recalc-${tableId}-${Math.floor(Date.now() / JOB_BUCKET_MS)}`;
      // BullMQ ignores an add under a running job's id, and that job may already have read the rows.
      if ((await this.queue.getJobState(jobId)) === 'active') jobId = `${jobId}-next`;
      await this.queue.add(
        'recalc',
        { tableId, workspaceId },
        {
          jobId,
          attempts: 3,
          backoff: { type: 'exponential', delay: 5_000 },
          removeOnComplete: true,
          removeOnFail: 50,
        },
      );
      return 'queued';
    } catch (error) {
      this.logger.warn(`Recalc queue unavailable, running inline for ${tableId}: ${String(error)}`);
      await this.recalcTable(tableId);
      return 'sync';
    }
  }

  /** All rows with data and computed merged, plus an evaluator over them (for previews and summaries). */
  async buildEvaluator(
    tableId: string,
    columns?: CustomTableColumn[],
  ): Promise<{
    evaluator: TableEvaluator;
    rows: CustomTableRow[];
    formulaColumns: FormulaColumnLike[];
    columns: CustomTableColumn[];
  }> {
    const allColumns = columns ?? (await this.columnRepository.find({ where: { tableId } }));
    const formulaColumns = formulaColumnsOf(allColumns);
    const rows = await this.rowRepository.find({
      where: { tableId },
      select: {
        id: true,
        rowNumber: true,
        data: true,
        computed: true,
      },
      order: { rowNumber: 'ASC', id: 'ASC' },
    });
    // Formula keys start empty: stale values of a removed or edited formula must not leak in.
    const data = rows.map(row => ({ ...toRecord(row.data) }));
    // Rows in several currencies: money converts at today's rate before it is added (#648).
    const money = await this.mixedMoney?.forRows(tableId, allColumns, formulaColumns, data);
    const today = await tableToday(this.rowRepository, tableId);
    const evaluator = new TableEvaluator(data, money ?? null, today);
    evaluator.computeAll(formulaColumns);
    return { evaluator, rows, formulaColumns, columns: allColumns };
  }

  /**
   * One recalc per table at a time. A call while one runs is queued to run
   * once after it (it may hold an edit the running one did not read); more
   * calls meanwhile join the queued one. `rateOnly`: the daily rate refresh
   * of converted cells (#648), which is no edit and leaves the rows'
   * `updated_at` alone (reports pick rows by it); an edit joining it wins.
   */
  recalcTable(
    tableId: string,
    { rateOnly = false }: { rateOnly?: boolean } = {},
  ): Promise<RecalcResult> {
    const running = this.running.get(tableId);
    if (!running) return this.start(tableId, rateOnly);
    const queued = this.queued.get(tableId);
    if (queued) {
      queued.rateOnly &&= rateOnly;
      return queued.run;
    }
    // Read when it starts: an edit that joins meanwhile turns rateOnly off.
    const next = { rateOnly, run: running as Promise<RecalcResult> };
    next.run = running
      .catch(() => undefined)
      .then(() => {
        this.queued.delete(tableId);
        return this.start(tableId, next.rateOnly);
      });
    this.queued.set(tableId, next);
    return next.run;
  }

  private start(tableId: string, rateOnly: boolean): Promise<RecalcResult> {
    const run = this.runRecalc(tableId, rateOnly).finally(() => this.running.delete(tableId));
    this.running.set(tableId, run);
    return run;
  }

  /** Under a lease per table, so several backends never recalc one table at once. */
  private async runRecalc(tableId: string, rateOnly: boolean): Promise<RecalcResult> {
    if (!this.lease) return this.recalcUnderLock(tableId, rateOnly);
    const result = await this.lease.run(
      `recalc:${tableId}`,
      { wait: true, ttlMs: RECALC_LEASE_MS },
      () => this.recalcUnderLock(tableId, rateOnly),
    );
    return result ?? { rows: 0, updated: 0 };
  }

  private async recalcUnderLock(tableId: string, rateOnly: boolean): Promise<RecalcResult> {
    const { evaluator, rows, formulaColumns, columns } = await this.buildEvaluator(tableId);
    const keys = formulaColumns.map(col => col.key);
    const updates: Array<{ id: string; computed: JsonObject }> = [];
    rows.forEach((row, index) => {
      const next: JsonObject = {};
      for (const key of keys) {
        next[key] = evaluator.rows[index][key] ?? null;
      }
      if (JSON.stringify(next) !== JSON.stringify(toRecord(row.computed))) {
        updates.push({ id: row.id, computed: next });
      }
    });
    for (let index = 0; index < updates.length; index += UPDATE_CHUNK) {
      await this.writeComputed(updates.slice(index, index + UPDATE_CHUNK), !rateOnly);
    }
    // What the converted cells just written are in, so a read knows when they go stale (#648).
    const stamp = this.mixedMoney?.stampFor(columns, evaluator.money) ?? null;
    if (stamp) {
      await this.rowRepository.query(
        `UPDATE custom_tables SET view_settings = jsonb_set(COALESCE(view_settings, '{}'::jsonb), '{convertedAt}', $1::jsonb)
         WHERE id = $2`,
        [JSON.stringify(stamp), tableId],
      );
    }
    return { rows: rows.length, updated: updates.length };
  }

  /** One statement per chunk: a row-by-row UPDATE would make a 5 000-row recalc crawl. */
  private async writeComputed(
    updates: Array<{ id: string; computed: JsonObject }>,
    touch: boolean,
  ): Promise<void> {
    if (!updates.length) {
      return;
    }
    const values: string[] = [];
    const params: unknown[] = [];
    updates.forEach((update, index) => {
      values.push(`($${index * 2 + 1}::uuid, $${index * 2 + 2}::jsonb)`);
      params.push(update.id, JSON.stringify(update.computed));
    });
    await this.rowRepository.query(
      `UPDATE custom_table_rows AS r SET computed = v.computed${touch ? ', updated_at = NOW()' : ''}
       FROM (VALUES ${values.join(', ')}) AS v(id, computed)
       WHERE r.id = v.id`,
      params,
    );
  }
}
