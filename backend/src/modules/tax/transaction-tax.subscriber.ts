import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type {
  DataSource,
  EntitySubscriberInterface,
  InsertEvent,
  QueryRunner,
  TransactionCommitEvent,
  TransactionRollbackEvent,
  UpdateEvent,
} from 'typeorm';
import { TaxSource, Transaction } from '../../entities/transaction.entity';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { rateOrNull } from '../exchange-rates/rate-lookup';
import { AFTER_COMMIT, setInvoiceDayRate } from '../payables/invoice-payment-parts';
import { invoiceFiguresOf, syncInvoiceRows } from '../payables/invoice-payment-tax';
import {
  assessAfterCommit,
  depthOf,
  type PendingRow,
  pendingAssessments,
  setAssessor,
} from './assess-after-commit';
import { toDateOnly } from './jurisdictions.service';
import { applyAssignment, assignmentInputOf, TaxAssignmentService } from './tax-assignment.service';

/** What the tax on a row depends on. */
const TAX_INPUTS = [
  'categoryId',
  'amount',
  'debit',
  'credit',
  'transactionDate',
  'transactionType',
  'transactionNature',
  'counterpartyCountry',
  'counterpartyVatId',
  'payeeId',
] as const satisfies ReadonlyArray<keyof Transaction>;

/** Tax figures a caller may have set itself in the same write (a split does). */
const TAX_OUTPUTS = ['taxRateId', 'taxAmount', 'taxSource'] as const;

/** What decides whether a row is still exactly an invoice's payment (`invoiceFiguresOf`). */
const INVOICE_INPUTS = [
  'amount',
  'debit',
  'credit',
  'currency',
  'transactionType',
  'splitGroupId',
] as const satisfies ReadonlyArray<keyof Transaction>;

function comparable(value: unknown): unknown {
  if (value instanceof Date) {
    return toDateOnly(value);
  }
  if (typeof value === 'number' || (typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value))) {
    return Number(value);
  }
  return value ?? null;
}

function changed(entity: Transaction, before: Transaction, field: keyof Transaction): boolean {
  const next = entity[field];
  return next !== undefined && comparable(next) !== comparable(before[field]);
}

/**
 * Assesses tax again whenever a saved edit changes what the tax depends on:
 * the category, the amount, the date, the other party. Without it, moving a
 * row from "Groceries" to "Office supplies" kept the rate of the old category,
 * and the return carried the stale figure.
 *
 * Only `save()` and `insert()` reach a subscriber; paths that write with `update()` call
 * `TaxAssignmentService.reassess` themselves. Rows in a filed return are left
 * alone — the edit guard refuses those changes before they get here.
 */
@Injectable()
export class TransactionTaxSubscriber implements EntitySubscriberInterface<Transaction> {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly taxAssignmentService: TaxAssignmentService,
    exchangeRates?: ExchangeRatesService,
  ) {
    dataSource.subscribers.push(this);
    setAssessor(rows => this.assess(rows));
    // An invoice paid into an account in another currency (`invoicePartsOf`).
    if (exchangeRates) {
      setInvoiceDayRate((from, to, date, workspaceId) =>
        rateOrNull(exchangeRates, from, to, workspaceId, date),
      );
    }
  }

  listenTo() {
    return Transaction;
  }

  /** New rows created without their tax, or restored with an invoice's (`invoice`). */
  private readonly needsTax = new WeakMap<object, { invoice: boolean }>();
  /** The inserts' query runners waiting to commit: shared with writers outside this module. */
  private readonly pending = pendingAssessments;
  /** Assessments started and not finished yet: nothing awaits them but `settled()`. */
  private readonly running = new Set<Promise<unknown>>();
  private readonly logger = new Logger(TransactionTaxSubscriber.name);

  /**
   * A row created without its tax (a payment recorded from a wallet, an
   * approved receipt, a file import) is assessed once its insert commits. A
   * creator that assessed it set the tax fields and is left alone, as is loan
   * interest, which counts only with its payment. Assessed afterwards, on its
   * own connection: resolving inside the insert would hold one connection and
   * wait for another, and a burst of such inserts could exhaust the pool.
   */
  beforeInsert(event: InsertEvent<Transaction>): void {
    const entity = event.entity as Transaction | undefined;
    if (!entity?.workspaceId || entity.taxLocked || entity.loanInterestOfId) {
      return;
    }
    // Restored with an invoice's figures (an undone delete): whether the row
    // still pays that invoice is checked once it is back.
    if (entity.taxSource === TaxSource.PARSED) {
      this.needsTax.set(entity, { invoice: true });
      return;
    }
    if (TAX_OUTPUTS.some(field => entity[field] !== undefined)) {
      return;
    }
    this.needsTax.set(entity, { invoice: false });
  }

  afterInsert(event: InsertEvent<Transaction>): void {
    const entity = event.entity as Transaction | undefined;
    const need = entity ? this.needsTax.get(entity) : undefined;
    if (!(entity?.id && need)) {
      return;
    }
    const runner = event.queryRunner;
    const rows = this.pending.get(runner) ?? [];
    rows.push({ workspaceId: entity.workspaceId, id: entity.id, depth: depthOf(runner), ...need });
    this.pending.set(runner, rows);
    if (!runner.isTransactionActive) {
      this.assessLater(runner);
    }
  }

  afterTransactionCommit(event: TransactionCommitEvent): void {
    // A released savepoint is not the commit: wait for the outermost one.
    if (!event.queryRunner.isTransactionActive) {
      this.assessLater(event.queryRunner);
    }
  }

  afterTransactionRollback(event: TransactionRollbackEvent): void {
    const runner = event.queryRunner;
    // A rolled-back savepoint drops only the rows inserted inside it.
    const kept = runner.isTransactionActive
      ? (this.pending.get(runner) ?? []).filter(row => row.depth <= depthOf(runner))
      : [];
    if (kept.length > 0) {
      this.pending.set(runner, kept);
    } else {
      this.pending.delete(runner);
    }
  }

  private assessLater(runner: QueryRunner): void {
    const rows = this.pending.get(runner);
    this.pending.delete(runner);
    if (rows?.length) {
      this.assess(rows);
    }
  }

  private assess(rows: PendingRow[]): void {
    const restored = rows.filter(row => row.invoice);
    const byWorkspace = new Map<string, string[]>();
    for (const row of rows.filter(row => !row.invoice)) {
      byWorkspace.set(row.workspaceId, [...(byWorkspace.get(row.workspaceId) ?? []), row.id]);
    }
    const run = new Promise(resolve => setImmediate(resolve)).then(() => {
      const work: Promise<unknown>[] = [];
      for (const row of restored) {
        // Cleared there when it no longer pays the invoice, and assessed through `assess` again.
        work.push(
          syncInvoiceRows(this.dataSource.manager, row.workspaceId, [row.id]).catch(error =>
            this.logger.warn(`Could not check the invoice of a restored row: ${String(error)}`),
          ),
        );
      }
      for (const [workspaceId, all] of byWorkspace) {
        // In parts: one query takes at most 65,535 parameters.
        for (let start = 0; start < all.length; start += 1000) {
          const ids = all.slice(start, start + 1000);
          work.push(
            this.taxAssignmentService.reassess(workspaceId, { ids }).catch((error: unknown) => {
              this.logger.warn(
                `Could not assess the tax of ${ids.length} new row(s): ${error instanceof Error ? error.message : String(error)}`,
              );
            }),
          );
        }
      }
      return Promise.all(work);
    });
    this.running.add(run);
    void run.finally(() => this.running.delete(run));
  }

  /**
   * Resolves once every assessment started so far has finished. For a script
   * that closes the app after writing rows: closing the pool cuts the query in flight.
   */
  async settled(): Promise<void> {
    while (this.running.size > 0) {
      await Promise.all(this.running);
    }
  }

  async beforeUpdate(event: UpdateEvent<Transaction>): Promise<void> {
    const entity = event.entity as Transaction | undefined;
    const before = event.databaseEntity;
    if (!(entity?.workspaceId && before) || before.taxLocked || entity.taxLocked) {
      return;
    }
    // A caller that set the figures itself (a split, a rate picked by hand) keeps them.
    if (TAX_OUTPUTS.some(field => changed(entity, before, field))) {
      return;
    }
    const parsed = before.taxSource === TaxSource.PARSED;
    // A new amount, currency, side or split asks again whether the row is an
    // invoice's payment: one that was may no longer be, one that dropped out
    // may be again. The invoice's VAT stays whatever category the row is moved to.
    const asInvoice =
      before.taxSource !== TaxSource.MANUAL &&
      INVOICE_INPUTS.some(field => changed(entity, before, field));
    if (!(asInvoice || (!parsed && TAX_INPUTS.some(field => changed(entity, before, field))))) {
      return;
    }

    const merged = { ...before } as Transaction;
    for (const [field, value] of Object.entries(entity)) {
      if (value !== undefined) {
        (merged as unknown as Record<string, unknown>)[field] = value;
      }
    }
    const found = asInvoice ? await invoiceFiguresOf(event.manager, merged) : null;
    // A row in another currency than its invoices: the engine's for now, its
    // invoices' once the save commits and the day's rate can be looked up.
    if (found === AFTER_COMMIT) {
      assessAfterCommit(event.manager, merged.workspaceId, [merged.id], true);
    }
    const invoice = found === AFTER_COMMIT ? null : found;
    if (!(invoice || parsed || TAX_INPUTS.some(field => changed(entity, before, field)))) {
      return;
    }
    applyAssignment(
      entity,
      invoice ??
        (await this.taxAssignmentService.resolve(assignmentInputOf(merged), event.manager)),
    );
  }
}
