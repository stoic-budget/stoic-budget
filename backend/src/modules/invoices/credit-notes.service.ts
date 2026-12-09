import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, In, Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { fromMinor, roundToScale } from '../../common/utils/money.util';
import { roundPriced } from '../../contracts/money/pricing';
import { normalizePagination } from '../../common/utils/pagination.util';
import { clockToday } from '../../common/utils/workspace-clock.util';
import type { CreateCreditNoteBody, InvoicesQuery } from '../../contracts';
import { Client } from '../../entities/client.entity';
import { CreditNote, CreditNoteStatus } from '../../entities/credit-note.entity';
import { CreditNoteApplication } from '../../entities/credit-note-application.entity';
import { CreditNoteLineItem } from '../../entities/credit-note-line-item.entity';
import { Invoice, InvoiceStatus } from '../../entities/invoice.entity';
import { InvoiceLineItem } from '../../entities/invoice-line-item.entity';
import { JournalEntry, JournalEntryStatus } from '../../entities/journal-entry.entity';
import { JournalLine } from '../../entities/journal-line.entity';
import { Payable } from '../../entities/payable.entity';
import { BusinessProfileService } from '../business-profile/business-profile.service';
import { asHttpError } from '../ledger/ledger-entries.service';
import { LedgerPostingError, LedgerPostingService } from '../ledger/ledger-posting.service';
import { PayablesService } from '../payables/payables.service';
import { creditedLines, fitToTarget, type ResolvedApplication } from './credit-note-lines';
import { buildCreditNotePdf } from './invoice-document';
import { docDecimals, documentLines, priceEach, totalsOf } from './invoice-pricing';
import { InvoiceXRechnungService } from './invoice-xrechnung.service';

/**
 * Credit notes: taking money back off invoices the client already has.
 *
 * A note is raised against invoices that exist, for amounts they can carry, so
 * there is no draft stage — one call numbers it, books the mirror of the
 * invoice's accrual, lowers each receivable and renders the document. Its lines
 * are copies of the credited invoices' lines, scaled when only part is
 * credited, so every tax rate comes back at the rate it went out at.
 */
@Injectable()
export class CreditNotesService {
  constructor(
    @InjectRepository(CreditNote)
    private readonly creditNoteRepository: Repository<CreditNote>,
    private readonly ledgerPostingService: LedgerPostingService,
    private readonly businessProfile: BusinessProfileService,
    private readonly payables: PayablesService,
    private readonly xrechnung: InvoiceXRechnungService,
  ) {}

  async findAll(workspaceId: string, filters: InvoicesQuery) {
    const { page, limit, skip } = normalizePagination(filters);
    const query = this.creditNoteRepository
      .createQueryBuilder('note')
      .leftJoinAndSelect('note.client', 'client')
      .where('note.workspaceId = :workspaceId', { workspaceId })
      .orderBy('note.issueDate', 'DESC')
      .addOrderBy('note.createdAt', 'DESC')
      .skip(skip)
      .take(limit);
    if (filters.clientId) {
      query.andWhere('note.clientId = :clientId', { clientId: filters.clientId });
    }
    const [data, total] = await query.getManyAndCount();
    return { data, total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
  }

  async findOne(id: string, workspaceId: string): Promise<CreditNote> {
    const note = await this.creditNoteRepository.findOne({
      where: { id, workspaceId },
      relations: { client: true, lineItems: true, applications: true },
      order: { lineItems: { sortOrder: 'ASC' } },
    });
    if (!note) {
      throw new NotFoundException(appError('CREDIT_NOTE_NOT_FOUND'));
    }
    return note;
  }

  /** The notes credited against one invoice, for its detail screen. */
  async findForInvoice(invoiceId: string, workspaceId: string): Promise<CreditNote[]> {
    const applications = await this.creditNoteRepository.manager
      .getRepository(CreditNoteApplication)
      .find({ where: { invoiceId, workspaceId } });
    if (applications.length === 0) {
      return [];
    }
    return this.creditNoteRepository.find({
      where: { id: In(applications.map(row => row.creditNoteId)), workspaceId },
      relations: { applications: true },
      order: { issueDate: 'DESC' },
    });
  }

  async create(
    workspaceId: string,
    userId: string,
    dto: CreateCreditNoteBody,
  ): Promise<CreditNote> {
    const issueDate = dto.issueDate ?? (await clockToday(this.creditNoteRepository, workspaceId));

    // Through the payables service: crediting an invoice down to what was paid
    // closes it, and that is announced once this transaction commits.
    return this.payables.inPaymentTransaction(async manager => {
      const resolved = await this.resolveApplications(manager, workspaceId, dto);
      const [first] = resolved;
      const note = await manager.getRepository(CreditNote).save(
        manager.getRepository(CreditNote).create({
          workspaceId,
          clientId: first.invoice.clientId,
          creditNoteNumber: await this.nextCreditNoteNumber(manager, workspaceId),
          status: CreditNoteStatus.ISSUED,
          issueDate,
          currency: first.invoice.currency,
          pricesIncludeTax: first.invoice.pricesIncludeTax,
          pricingVersion: first.invoice.pricingVersion,
          reason: dto.reason ?? null,
          createdById: userId,
        }),
      );

      const groups = await this.copyLines(manager, note, resolved);
      const lineItems = groups.flatMap(group => group.lines);
      const priced = await priceEach(
        manager,
        groups,
        note.pricesIncludeTax,
        note.pricingVersion,
        docDecimals(note),
      );
      const totals = totalsOf(priced);
      if (totals.total <= 0) {
        throw new BadRequestException(appError('CREDIT_NOTE_ZERO_TOTAL'));
      }
      Object.assign(note, totals);

      // Each invoice is credited with what its own lines add up to: what was
      // asked, or a cent below it when a tax step leaves no exact sum (#617).
      const applications = manager.getRepository(CreditNoteApplication);
      let offset = 0;
      for (const group of groups) {
        const amount = totalsOf(priced.slice(offset, offset + group.lines.length)).total;
        offset += group.lines.length;
        if (amount <= 0) {
          continue;
        }
        await applications.save(
          applications.create({
            creditNoteId: note.id,
            invoiceId: group.application.invoice.id,
            workspaceId,
            amount,
          }),
        );
        await this.reduceReceivable(manager, workspaceId, group.application.invoice, amount);
      }

      try {
        const entry = await this.ledgerPostingService.postCreditNote(manager, {
          workspaceId,
          entryDate: issueDate,
          currency: note.currency,
          lines: priced.map(line => ({
            amount: fromMinor(line.netMinor),
            taxAmount: fromMinor(line.taxMinor),
            categoryId: line.categoryId,
          })),
          memo: `Credit note ${note.creditNoteNumber}`,
          userId,
        });
        note.journalEntryId = entry.id;
      } catch (error) {
        // Same rule as the invoice send: a workspace that never opted into the
        // ledger still gets its credit note, anything else is a real failure.
        if (!(error instanceof LedgerPostingError && error.code === 'LEDGER_DISABLED')) {
          // A missing rate is a 422 with the currency named, not a 500.
          throw asHttpError(error);
        }
      }

      const saved = await manager.getRepository(CreditNote).save(note);

      // Written last and through `update`: the bytes must never ride along on
      // a saved entity and end up in a response.
      // As an invoice: a German business's credit note is kept as a ZUGFeRD
      // hybrid (type 381) when its XRechnung can be written.
      const pdf = await this.xrechnung.creditNoteHybridPdf(
        manager,
        saved,
        await this.renderPdf(manager, saved, lineItems, resolved),
      );
      const fileHash = createHash('sha256').update(pdf).digest('hex');
      await manager
        .getRepository(CreditNote)
        .update({ id: saved.id }, { fileData: pdf, fileSize: pdf.length, fileHash });
      saved.fileSize = pdf.length;
      saved.fileHash = fileHash;
      saved.lineItems = lineItems;
      return saved;
    });
  }

  /**
   * Undoes a credit note: reverses its entry, gives each invoice back what it
   * credited, and leaves the note itself in place marked void — a numbered
   * document that was sent out is never deleted.
   */
  async void(id: string, workspaceId: string, userId: string): Promise<CreditNote> {
    // Through the payables service: crediting an invoice down to what was paid
    // closes it, and that is announced once this transaction commits.
    return this.payables.inPaymentTransaction(async manager => {
      const notes = manager.getRepository(CreditNote);
      const note = await notes.findOne({
        where: { id, workspaceId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!note) {
        throw new NotFoundException(appError('CREDIT_NOTE_NOT_FOUND'));
      }
      if (note.status === CreditNoteStatus.VOID) {
        throw new ConflictException(appError('CREDIT_NOTE_ALREADY_VOID'));
      }

      const applications = await manager
        .getRepository(CreditNoteApplication)
        .find({ where: { creditNoteId: note.id, workspaceId } });
      for (const application of applications) {
        const invoice = await manager
          .getRepository(Invoice)
          .findOne({ where: { id: application.invoiceId, workspaceId } });
        if (invoice) {
          await this.reduceReceivable(manager, workspaceId, invoice, -Number(application.amount));
        }
      }

      if (note.journalEntryId) {
        const entry = await manager.getRepository(JournalEntry).findOne({
          where: { id: note.journalEntryId, workspaceId },
          lock: { mode: 'pessimistic_write' },
        });
        if (entry && entry.status === JournalEntryStatus.POSTED && !entry.reversalOfId) {
          entry.lines = await manager
            .getRepository(JournalLine)
            .find({ where: { entryId: entry.id }, order: { lineNo: 'ASC' } });
          await this.ledgerPostingService.reverseWithin(manager, entry, { userId });
        }
      }

      note.status = CreditNoteStatus.VOID;
      return notes.save(note);
    });
  }

  async getPdf(id: string, workspaceId: string): Promise<{ fileName: string; data: Buffer }> {
    const note = await this.creditNoteRepository
      .createQueryBuilder('note')
      .addSelect('note.fileData')
      .where('note.id = :id AND note.workspaceId = :workspaceId', { id, workspaceId })
      .getOne();
    if (!note?.fileData) {
      throw new NotFoundException(appError('CREDIT_NOTE_PDF_NOT_FOUND'));
    }
    return { fileName: `${note.creditNoteNumber ?? 'credit-note'}.pdf`, data: note.fileData };
  }

  /** What the invoices can carry, and how much of each is being credited. */
  private async resolveApplications(
    manager: EntityManager,
    workspaceId: string,
    dto: CreateCreditNoteBody,
  ): Promise<ResolvedApplication[]> {
    const invoices = manager.getRepository(Invoice);
    const resolved: ResolvedApplication[] = [];

    for (const wanted of dto.applications) {
      const invoice = await invoices.findOne({
        where: { id: wanted.invoiceId, workspaceId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!invoice) {
        throw new NotFoundException(appError('INVOICE_NOT_FOUND'));
      }
      // A draft was never sent and a void'd invoice no longer stands: neither
      // is a document there is anything to credit against.
      if (invoice.status === InvoiceStatus.DRAFT || invoice.status === InvoiceStatus.VOID) {
        throw new BadRequestException(appError('CREDIT_NOTE_INVOICE_NOT_CREDITABLE'));
      }

      const creditable = roundToScale(
        Number(invoice.total) - (await this.creditedSoFar(manager, invoice.id)),
      );
      const decimals = docDecimals(invoice);
      const requested = roundPriced(Number(wanted.amount ?? creditable), decimals);
      if (requested <= 0 || requested > creditable + 0.005) {
        throw new BadRequestException(
          appError('CREDIT_NOTE_EXCEEDS_INVOICE', {
            number: invoice.invoiceNumber ?? invoice.id,
            creditable: creditable.toFixed(decimals),
          }),
        );
      }

      const lines = await manager
        .getRepository(InvoiceLineItem)
        .find({ where: { invoiceId: invoice.id }, order: { sortOrder: 'ASC' } });
      resolved.push({
        invoice,
        lines,
        // Crediting part of an invoice scales its lines, so each rate keeps its
        // share of the tax instead of the whole credit landing on one line.
        factor: Number(invoice.total) === 0 ? 0 : requested / Number(invoice.total),
        target: Math.min(requested, creditable),
      });
    }

    if (new Set(resolved.map(row => row.invoice.clientId)).size > 1) {
      throw new BadRequestException(appError('CREDIT_NOTE_MIXED_CLIENTS'));
    }
    if (new Set(resolved.map(row => row.invoice.currency.toUpperCase())).size > 1) {
      throw new BadRequestException(appError('CREDIT_NOTE_MIXED_CURRENCIES'));
    }
    // The note prices every line one way: a gross invoice read as net is over-credited.
    if (new Set(resolved.map(row => row.invoice.pricesIncludeTax)).size > 1) {
      throw new BadRequestException(appError('CREDIT_NOTE_MIXED_TAX_MODES'));
    }
    return resolved;
  }

  private async creditedSoFar(manager: EntityManager, invoiceId: string): Promise<number> {
    const row = await manager
      .getRepository(CreditNoteApplication)
      .createQueryBuilder('application')
      .select('COALESCE(SUM(application.amount), 0)', 'sum')
      .innerJoin(CreditNote, 'note', 'note.id = application.creditNoteId')
      .where('application.invoiceId = :invoiceId', { invoiceId })
      .andWhere('note.status = :status', { status: CreditNoteStatus.ISSUED })
      .getRawOne<{ sum: string }>();
    return roundToScale(Number(row?.sum ?? 0));
  }

  /** The invoice number a credited line carries, so the client can match it. */
  private linePrefix(application: ResolvedApplication): string {
    return `${application.invoice.invoiceNumber ?? application.invoice.id}: `;
  }

  /** The note's lines, kept grouped by the invoice they came off. */
  private async copyLines(
    manager: EntityManager,
    note: CreditNote,
    resolved: ResolvedApplication[],
  ): Promise<Array<{ application: ResolvedApplication; lines: CreditNoteLineItem[] }>> {
    const repo = manager.getRepository(CreditNoteLineItem);
    const groups: Array<{ application: ResolvedApplication; lines: CreditNoteLineItem[] }> = [];
    let sortOrder = 0;
    const { pricesIncludeTax: gross, pricingVersion: version } = note;
    const decimals = docDecimals(note);
    for (const application of resolved) {
      const rows = creditedLines(application, this.linePrefix(application), decimals).map(line =>
        repo.create({ ...line, creditNoteId: note.id, sortOrder: sortOrder++ }),
      );
      if (application.factor !== 1)
        await fitToTarget(manager, rows, gross, application.target, version, decimals);
      groups.push({ application, lines: await repo.save(rows) });
    }
    return groups;
  }

  /**
   * Lowers what the client owes on the invoice, then lets the receivable's own
   * rule decide its status: a part-paid invoice credited down to what has
   * already arrived is paid, and nothing more is owed on it.
   */
  private async reduceReceivable(
    manager: EntityManager,
    workspaceId: string,
    invoice: Invoice,
    amount: number,
  ): Promise<void> {
    if (!invoice.payableId) {
      return;
    }
    const payables = manager.getRepository(Payable);
    const payable = await payables.findOne({
      where: { id: invoice.payableId, workspaceId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!payable) {
      return;
    }
    payable.amount = roundToScale(Number(payable.amount) - amount);
    await payables.save(payable);
    await this.payables.recomputeFromPayments(manager, payable.id, workspaceId);
  }

  private async renderPdf(
    manager: EntityManager,
    note: CreditNote,
    lineItems: CreditNoteLineItem[],
    resolved: ResolvedApplication[],
  ): Promise<Buffer> {
    const client = await manager
      .getRepository(Client)
      .findOneOrFail({ where: { id: note.clientId, workspaceId: note.workspaceId } });
    const profile = await this.businessProfile.get(note.workspaceId);
    return buildCreditNotePdf({
      creditNote: note,
      client,
      profile,
      lines: await documentLines(
        manager,
        lineItems,
        note.pricesIncludeTax,
        note.pricingVersion,
        docDecimals(note),
      ),
      creditedInvoices: resolved.map(
        row => row.invoice.invoiceNumber ?? row.invoice.id.slice(0, 8),
      ),
      logo: await this.businessProfile.logoDataUri(profile),
    });
  }

  private async nextCreditNoteNumber(manager: EntityManager, workspaceId: string): Promise<string> {
    await manager.query(
      `INSERT INTO "invoice_counters" ("workspace_id") VALUES ($1) ON CONFLICT DO NOTHING`,
      [workspaceId],
    );
    const rows: Array<{ prefix: string; note_no: string }> = await manager.query(
      `WITH taken AS (
         UPDATE "invoice_counters" SET "next_credit_note_no" = "next_credit_note_no" + 1
          WHERE "workspace_id" = $1
          RETURNING "credit_note_prefix" AS "prefix", "next_credit_note_no" - 1 AS "note_no"
       )
       SELECT "prefix", "note_no" FROM taken`,
      [workspaceId],
    );
    return `${rows[0].prefix}${rows[0].note_no}`;
  }
}
