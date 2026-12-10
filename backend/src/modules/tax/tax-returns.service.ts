import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { clockToday } from '../../common/utils/workspace-clock.util';
import { Severity } from '../../entities/audit-event.entity';
import { TaxReturn, TaxReturnStatus } from '../../entities/tax-return.entity';
import { Transaction } from '../../entities/transaction.entity';
import { AuditService } from '../audit/audit.service';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import type { TaxDeadlineResolvedEvent } from '../notifications/events/notification-events';
import { assertFilable, filingTime, idsToUnlock, withNotInFiledReturn } from './filed-periods';
import { JurisdictionAdoptionService } from './jurisdiction-adoption.service';
import { JurisdictionsService } from './jurisdictions.service';
import { figuresOf, recordFiguresOf } from './return-figures';
import { computeReturnTotals, type ReturnTotals } from './return-totals';
import { recordStatusChange } from './tax-return-audit';
import {
  buildFileName,
  buildTaxReturnCsv,
  buildTaxReturnPdf,
  buildTaxReturnXlsx,
  type TaxReturnDocumentInput,
} from './tax-return-document';
import { refreshInvoiceRows } from './waiting-invoice-rows';

export type { ReturnTotals };

/**
 * Builds and files a period's tax return.
 *
 * A draft is recomputed from the transactions every time it is read, so it
 * always reflects the current data. Filing freezes the figures, writes a
 * line-by-line snapshot and locks the transactions behind it.
 *
 * Reverse-charge rows report their notional figure on both sides, where the
 * two entries cancel and leave the net unchanged.
 */
const figure = (value: number | string | null) => (value === null ? null : Number(value));

@Injectable()
export class TaxReturnsService {
  private readonly logger = new Logger(TaxReturnsService.name);

  constructor(
    @InjectRepository(TaxReturn)
    private readonly returnRepository: Repository<TaxReturn>,
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    private readonly adoptionService: JurisdictionAdoptionService,
    private readonly exchangeRatesService: ExchangeRatesService,
    private readonly jurisdictionsService: JurisdictionsService,
    private readonly auditService: AuditService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  /**
   * Totals for a period, in the jurisdiction's currency.
   *
   * Every transaction is converted at the rate for its own date. Converting at
   * today's rate would make a filed return drift with the market, and would
   * give a different answer each time it was opened.
   */
  async computeTotals(
    workspaceId: string,
    periodStart: string,
    periodEnd: string,
  ): Promise<ReturnTotals> {
    const jurisdiction = await this.adoptionService.getCurrentJurisdiction(workspaceId);
    if (!jurisdiction) {
      throw new BadRequestException(appError('TAX_RETURN_NO_JURISDICTION'));
    }

    return computeReturnTotals(
      this.transactionRepository,
      this.exchangeRatesService,
      jurisdiction.currency,
      { workspaceId, periodStart, periodEnd },
    );
  }

  /** The period computed live, as the page reads it. */
  async preview(workspaceId: string, periodStart: string, periodEnd: string) {
    const totals = await this.computeTotals(workspaceId, periodStart, periodEnd);
    return { ...totals, ...figuresOf(totals) };
  }

  private async withLiveFigures(workspaceId: string, row: TaxReturn) {
    // No jurisdiction now: nothing to compute from, so the stored figures are not vouched for.
    const live = await this.computeTotals(workspaceId, row.periodStart, row.periodEnd)
      .then(recordFiguresOf)
      .catch((error: unknown) => {
        if (error instanceof BadRequestException) {
          return { outputTax: null, inputTax: null, netPayable: null };
        }
        throw error;
      });
    return { ...row, ...live };
  }

  async findAll(workspaceId: string) {
    const returns = await this.returnRepository.find({
      where: { workspaceId },
      order: { periodStart: 'DESC' },
    });
    // A draft's stored figures are only what converted when it was last read.
    return Promise.all(
      returns.map(async row =>
        row.status === TaxReturnStatus.FILED ? row : this.withLiveFigures(workspaceId, row),
      ),
    );
  }

  /**
   * The return for a period, recomputed when it is still a draft.
   *
   * A filed return is returned exactly as it was submitted: recomputing it
   * would show figures that differ from the ones sent to the tax authority.
   * It carries the rows of its period it does not hold, filed or not since (#669).
   */
  async getForPeriod(workspaceId: string, periodStart: string, periodEnd: string) {
    if (periodEnd < periodStart) {
      throw new BadRequestException(appError('TAX_RETURN_PERIOD_INVALID'));
    }

    const existing = await this.returnRepository.findOne({
      where: { workspaceId, periodStart, periodEnd },
    });

    if (existing?.status === TaxReturnStatus.FILED) {
      return withNotInFiledReturn(this.transactionRepository, existing, this.exchangeRatesService);
    }

    const totals = await this.computeTotals(workspaceId, periodStart, periodEnd);
    const jurisdiction = await this.adoptionService.getCurrentJurisdiction(workspaceId);

    const draft = await this.returnRepository.save({
      ...(existing ?? {}),
      workspaceId,
      // biome-ignore lint/style/noNonNullAssertion: computeTotals already threw if absent.
      jurisdictionId: jurisdiction!.id,
      periodStart,
      periodEnd,
      status: TaxReturnStatus.DRAFT,
      outputTax: totals.outputTax,
      inputTax: totals.inputTax,
      netPayable: totals.netPayable,
      currency: totals.currency,
      filedAt: null,
      snapshot: null,
    });
    const saved = await this.returnRepository.findOneByOrFail({ id: draft.id });
    return totals.missingRates.length > 0 ? { ...saved, ...figuresOf(totals) } : saved;
  }

  /**
   * Files a period.
   *
   * Everything happens in one database transaction: the snapshot and the row
   * locks must land together, or a crash between them would leave a return
   * claiming to be filed over transactions that are still editable.
   */
  async file(
    workspaceId: string,
    periodStart: string,
    periodEnd: string,
    userId?: string,
  ): Promise<TaxReturn> {
    const existing = await this.returnRepository.findOne({
      where: { workspaceId, periodStart, periodEnd },
    });

    // A provider's rate may have arrived since: filing takes the figures it gives.
    await refreshInvoiceRows(this.transactionRepository.manager, workspaceId);
    const totals = await this.computeTotals(workspaceId, periodStart, periodEnd);
    if (totals.missingRates.length > 0) {
      const currencies = [
        ...new Set(
          totals.missingRates.map(row => (row.to ? `${row.currency} → ${row.to}` : row.currency)),
        ),
      ].join(', ');
      throw new BadRequestException({
        ...appError('TAX_RETURN_MISSING_RATES', {
          count: new Set(totals.missingRates.map(row => row.transactionId)).size,
          currencies,
        }),
        missingRates: totals.missingRates,
      });
    }
    const jurisdiction = await this.adoptionService.getCurrentJurisdiction(workspaceId);

    const filed = await this.returnRepository.manager.transaction(async manager => {
      // Checked under the workspace's filing lock: two filings at once cannot both pass.
      await assertFilable(manager, { workspaceId, periodStart, periodEnd }, existing);
      const saved = await manager.save(TaxReturn, {
        ...(existing ?? {}),
        workspaceId,
        // biome-ignore lint/style/noNonNullAssertion: computeTotals already threw if absent.
        jurisdictionId: jurisdiction!.id,
        periodStart,
        periodEnd,
        status: TaxReturnStatus.FILED,
        outputTax: totals.outputTax,
        inputTax: totals.inputTax,
        netPayable: totals.netPayable,
        currency: totals.currency,
        filedAt: await filingTime(manager),
        snapshot: totals.lines,
      });

      const transactionIds = [...new Set(totals.lines.map(line => line.transactionId))];
      if (transactionIds.length > 0) {
        await manager
          .createQueryBuilder()
          .update(Transaction)
          .set({ taxLocked: true })
          .whereInIds(transactionIds)
          .execute();
      }

      this.logger.log(
        `Filed ${periodStart}..${periodEnd} for workspace ${workspaceId}: ` +
          `${totals.netPayable} ${totals.currency} over ${transactionIds.length} transactions`,
      );

      return saved;
    });

    await recordStatusChange(this.auditService, this.logger, {
      workspaceId,
      userId,
      before: existing,
      after: filed,
    });
    this.eventEmitter.emit('tax.deadline.resolved', {
      workspaceId,
      kind: 'vat_return',
      periodEnd,
    } satisfies TaxDeadlineResolvedEvent);
    return this.returnRepository.findOneByOrFail({ id: filed.id });
  }

  /**
   * Reopens a filed period.
   *
   * Kept deliberately explicit rather than allowing a silent recompute: it
   * unlocks the transactions and discards the record of what was submitted, so
   * it should be a decision, not a side effect of editing something.
   */
  async reopen(
    workspaceId: string,
    periodStart: string,
    periodEnd: string,
    userId?: string,
  ): Promise<TaxReturn> {
    const existing = await this.returnRepository.findOne({
      where: { workspaceId, periodStart, periodEnd },
    });

    if (!existing || existing.status !== TaxReturnStatus.FILED) {
      throw new BadRequestException(appError('TAX_RETURN_NOT_FILED'));
    }

    const reopened = await this.returnRepository.manager.transaction(async manager => {
      // Rows another filed return still holds stay locked (read under the filing lock).
      const lockedIds = await idsToUnlock(manager, existing);
      if (lockedIds.length > 0) {
        await manager
          .createQueryBuilder()
          .update(Transaction)
          .set({ taxLocked: false })
          .whereInIds(lockedIds)
          .execute();
      }

      return manager.save(TaxReturn, {
        ...existing,
        status: TaxReturnStatus.DRAFT,
        filedAt: null,
        snapshot: null,
      });
    });

    // Reopening unlocks transactions and discards what was submitted, so it is
    // flagged for review rather than logged as routine.
    await recordStatusChange(this.auditService, this.logger, {
      workspaceId,
      userId,
      before: existing,
      after: reopened,
      severity: Severity.WARN,
    });
    return reopened;
  }

  /**
   * Everything a document needs for a period.
   *
   * A filed return is rendered from its snapshot and its own jurisdiction, not
   * from today's data or today's country: the document has to show what was
   * submitted, even if the workspace has since moved elsewhere.
   */
  async buildDocumentInput(
    workspaceId: string,
    periodStart: string,
    periodEnd: string,
  ): Promise<TaxReturnDocumentInput> {
    const record = await this.getForPeriod(workspaceId, periodStart, periodEnd);
    const isFiled = record.status === TaxReturnStatus.FILED;

    const jurisdiction = isFiled
      ? await this.jurisdictionsService.findById(record.jurisdictionId)
      : await this.adoptionService.getCurrentJurisdiction(workspaceId);

    const { lines, missingRates } = isFiled
      ? { lines: record.snapshot ?? [], missingRates: [] }
      : await this.computeTotals(workspaceId, periodStart, periodEnd);

    return {
      jurisdictionName: jurisdiction?.name ?? '—',
      taxName: jurisdiction?.taxName ?? '',
      periodStart,
      periodEnd,
      status: isFiled ? 'filed' : 'draft',
      filedAt: record.filedAt
        ? await clockToday(this.returnRepository, workspaceId, new Date(record.filedAt))
        : null,
      currency: record.currency,
      outputTax: figure(record.outputTax),
      inputTax: figure(record.inputTax),
      netPayable: figure(record.netPayable),
      lines,
      missingRates,
    };
  }

  async export(
    workspaceId: string,
    periodStart: string,
    periodEnd: string,
    format: 'pdf' | 'xlsx' | 'csv',
  ): Promise<{ buffer: Buffer; fileName: string; contentType: string }> {
    const input = await this.buildDocumentInput(workspaceId, periodStart, periodEnd);

    if (format === 'csv') {
      return {
        buffer: buildTaxReturnCsv(input),
        fileName: buildFileName(input, 'csv'),
        contentType: 'text/csv; charset=utf-8',
      };
    }

    if (format === 'pdf') {
      return {
        buffer: await buildTaxReturnPdf(input),
        fileName: buildFileName(input, 'pdf'),
        contentType: 'application/pdf',
      };
    }

    return {
      buffer: buildTaxReturnXlsx(input),
      fileName: buildFileName(input, 'xlsx'),
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  }
}
