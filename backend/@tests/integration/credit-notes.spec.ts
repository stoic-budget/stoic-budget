/**
 * Integration test — credit notes, against a real Postgres with the ledger on.
 *
 * A credit note touches four things at once: its own numbering, the lines and
 * their tax, the receivable the invoice opened, and the journal entry that
 * mirrors the invoice's accrual. Only a database shows whether all four agree.
 */
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { HttpException, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Client as PgClient } from 'pg';
import { DataSource, type Repository } from 'typeorm';
import { parsePdf } from '../../src/common/utils/pdf-text.util';

import * as entityIndex from '../../src/entities';
import {
  Client,
  CreditNote,
  CreditNoteStatus,
  Invoice,
  InvoiceStatus,
  JournalLine,
  Payable,
  PayableDirection,
  PayableStatus,
  TaxRate,
  User,
  Workspace,
} from '../../src/entities';
import { BusinessProfileService } from '../../src/modules/business-profile/business-profile.service';
import { ExchangeRatesService } from '../../src/modules/exchange-rates/exchange-rates.service';
import { CreditNotesService } from '../../src/modules/invoices/credit-notes.service';
import { InvoiceSettingsService } from '../../src/modules/invoices/invoice-settings.service';
import { InvoiceXRechnungService } from '../../src/modules/invoices/invoice-xrechnung.service';
import { InvoicesService } from '../../src/modules/invoices/invoices.service';
import { PublicInvoicesService } from '../../src/modules/invoices/public-invoices.service';
import { LedgerAccountsService } from '../../src/modules/ledger/ledger-accounts.service';
import { LedgerPostingService } from '../../src/modules/ledger/ledger-posting.service';
import { NotificationsService } from '../../src/modules/notifications/notifications.service';
import { PayablesService } from '../../src/modules/payables/payables.service';
import { invoiceOwedBack, stampCreditedInFull } from '../../src/modules/payables/payable-credits';
import { PayablesExportService } from '../../src/modules/payables/payables-export.service';
import { UnbookedPaymentsService } from '../../src/modules/payables/unbooked-payments.service';
import { WorkspaceCurrencyService } from '../../src/modules/workspaces/workspace-currency.service';
import { APP_NAME } from '../../src/common/brand';

const BASE_URL = process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_credit_notes_${process.pid}`;

function scratchUrl(database: string): string {
  const url = new URL(BASE_URL);
  url.pathname = `/${database}`;
  return url.toString();
}

const ENTITIES = Object.values(entityIndex).filter(
  (value): value is Function => typeof value === 'function',
);

/** Loaded through Vite: TypeORM's glob loader would bypass the test transform. */
function loadMigrations(): Function[] {
  const modules = import.meta.glob<Record<string, unknown>>('../../src/migrations/*.ts', {
    eager: true,
  });
  return Object.keys(modules)
    .sort()
    .flatMap(file =>
      Object.values(modules[file]).filter(
        (value): value is Function => typeof value === 'function',
      ),
    );
}

describe('credit notes (real Postgres)', () => {
  vi.setConfig({ testTimeout: 240_000 });

  let dataSource: DataSource;
  let invoices: InvoicesService;
  let creditNotes: CreditNotesService;
  let payables: PayablesService;
  let publicInvoices: PublicInvoicesService;
  let payableRepo: Repository<Payable>;
  let noteRepo: Repository<CreditNote>;
  let profiles: BusinessProfileService;
  let workspaceId: string;
  let userId: string;
  let clientId: string;
  let otherClientId: string;
  let vatRateId: string;
  const eventEmitter = { emit: vi.fn() };

  async function errorOf(promise: Promise<unknown>) {
    try {
      await promise;
    } catch (error) {
      const http = error as HttpException;
      return { status: http.getStatus(), code: (http.getResponse() as { code?: string }).code };
    }
    return null;
  }

  /** A sent invoice of `amount` plus 12% VAT, and the receivable it opened. */
  async function sentInvoice(
    amount: number,
    overrides: { clientId?: string; taxRateId?: string | null; dueDate?: string } = {},
  ): Promise<{ invoice: Invoice; payable: Payable }> {
    const draft = await invoices.create(workspaceId, {
      clientId: overrides.clientId ?? clientId,
      issueDate: '2026-03-01',
      dueDate: overrides.dueDate ?? '2026-03-15',
      lineItems: [
        {
          description: 'Consulting',
          quantity: 1,
          unitPrice: amount,
          taxRateId: overrides.taxRateId === undefined ? vatRateId : (overrides.taxRateId ?? undefined),
        },
      ],
    });
    const invoice = await invoices.send(draft.id, workspaceId, userId);
    const payable = await payableRepo.findOneByOrFail({ id: invoice.payableId as string });
    return { invoice, payable };
  }

  /** Debits minus credits on the receivables account, in the base currency. */
  async function receivableBalance(): Promise<number> {
    const row: { balance: string } = (
      await dataSource.query(
        `SELECT COALESCE(SUM(line."base_debit") - SUM(line."base_credit"), 0)::text AS balance
           FROM "journal_lines" line
           JOIN "journal_entries" entry ON entry."id" = line."entry_id"
           JOIN "ledger_accounts" account ON account."id" = line."account_id"
          WHERE entry."workspace_id" = $1
            -- Same rule the ledger's own reports use: a reversed entry still
            -- stands in the books, beside the reversal that mirrors it.
            AND entry."status" <> 'draft'
            AND account."code" = 'ASSET_RECEIVABLES'`,
        [workspaceId],
      )
    )[0];
    return Number(row.balance);
  }

  beforeAll(async () => {
    const admin = new PgClient({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.query(`CREATE DATABASE ${SCRATCH_DB}`);
    await admin.end();

    dataSource = new DataSource({
      type: 'postgres',
      url: scratchUrl(SCRATCH_DB),
      entities: ENTITIES,
      migrations: loadMigrations(),
      synchronize: false,
      logging: false,
    });
    await dataSource.initialize();
    await dataSource.runMigrations();

    const moduleRef = await Test.createTestingModule({
      providers: [
        InvoicesService,
        CreditNotesService,
        PublicInvoicesService,
        InvoiceXRechnungService,
        InvoiceSettingsService,
        BusinessProfileService,
        WorkspaceCurrencyService,
        PayablesService,
        PayablesExportService,
        UnbookedPaymentsService,
        LedgerPostingService,
        LedgerAccountsService,
        {
          provide: ExchangeRatesService,
          // Foreign-currency (yen) invoices post at this invented rate; euro ones never ask.
          useValue: {
            getRateQuote: vi.fn().mockResolvedValue({ rate: 0.0065, rateDate: '2026-03-01', stale: false }),
            getRate: vi.fn(),
            // The summary's day rates: yen at 0.006 in November, 0.007 from December (invented).
            getRateOrNull: vi.fn(async (from: string, to: string, on?: Date | string) => {
              if (from === to) return 1;
              if (from !== 'JPY') return null;
              const day = typeof on === 'string' ? on : (on?.toISOString().slice(0, 10) ?? '2026-12-26');
              return day < '2026-12-01' ? 0.006 : 0.007;
            }),
            workspaceTimeZone: vi.fn(async () => 'UTC'),
          },
        },
        { provide: NotificationsService, useValue: { createForWorkspaceMembers: vi.fn() } },
        { provide: EventEmitter2, useValue: eventEmitter },
        ...ENTITIES.map(entity => ({
          provide: getRepositoryToken(entity),
          useValue: dataSource.getRepository(entity),
        })),
      ],
    }).compile();
    invoices = moduleRef.get(InvoicesService);
    creditNotes = moduleRef.get(CreditNotesService);
    payables = moduleRef.get(PayablesService);
    publicInvoices = moduleRef.get(PublicInvoicesService);
    payableRepo = dataSource.getRepository(Payable);
    noteRepo = dataSource.getRepository(CreditNote);

    workspaceId = (
      await dataSource
        .getRepository(Workspace)
        .save({ name: 'Credit WS', currency: 'EUR', ledgerBaseCurrency: 'EUR' })
    ).id;
    userId = (
      await dataSource.getRepository(User).save(
        dataSource.getRepository(User).create({
          email: `credit-${randomUUID()}@example.com`,
          passwordHash: 'x',
          name: 'Credit Tester',
          workspaceId,
        }),
      )
    ).id;
    const clients = dataSource.getRepository(Client);
    clientId = (
      await clients.save({ workspaceId, name: 'Beta GmbH', currency: 'EUR', locale: 'en' })
    ).id;
    otherClientId = (
      await clients.save({ workspaceId, name: 'Gamma Ltd', currency: 'EUR', locale: 'en' })
    ).id;
    profiles = moduleRef.get(BusinessProfileService);
    await profiles.update(workspaceId, {
      legalName: `${APP_NAME} Software OÜ`,
      addressLines: 'Tartu mnt 67\n10115 Tallinn',
      registrationId: '16123456',
      taxId: 'EE102345678',
    });
    vatRateId = (
      await dataSource
        .getRepository(TaxRate)
        .save(dataSource.getRepository(TaxRate).create({ workspaceId, name: 'VAT 12%', rate: 12 }))
    ).id;
    await moduleRef.get(LedgerAccountsService).systemAccountIds(workspaceId);
  });

  afterAll(async () => {
    await dataSource?.destroy();
    const admin = new PgClient({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  });

  afterEach(async () => {
    await dataSource.query('DELETE FROM "credit_note_applications"');
    await dataSource.query('DELETE FROM "credit_note_line_items"');
    await dataSource.query('DELETE FROM "credit_notes"');
    await dataSource.query('DELETE FROM "invoice_line_items"');
    await dataSource.query('DELETE FROM "invoices"');
    await dataSource.query('DELETE FROM "payable_payments"');
    await dataSource.query('DELETE FROM "payables"');
    // A booked entry cannot be deleted while the ledger's guards are on, and
    // this scratch database is not the ledger's history: switch them off for
    // the wipe and back on for the next test.
    await dataSource.query('ALTER TABLE "journal_entries" DISABLE TRIGGER USER');
    await dataSource.query('ALTER TABLE "journal_lines" DISABLE TRIGGER USER');
    await dataSource.query('DELETE FROM "journal_lines"');
    await dataSource.query('DELETE FROM "journal_entries"');
    await dataSource.query('ALTER TABLE "journal_lines" ENABLE TRIGGER USER');
    await dataSource.query('ALTER TABLE "journal_entries" ENABLE TRIGGER USER');
  });

  it('credits a whole invoice: nothing is owed and the receivable is back to zero', async () => {
    const { invoice } = await sentInvoice(1000);
    expect(Number(invoice.total)).toBe(1120);
    expect(await receivableBalance()).toBe(1120);

    const note = await creditNotes.create(workspaceId, userId, {
      applications: [{ invoiceId: invoice.id }],
      reason: 'Project cancelled',
    });

    expect(note.creditNoteNumber).toMatch(/^CN-\d+$/);
    expect(Number(note.total)).toBe(1120);
    expect(Number(note.taxTotal)).toBe(120);
    // The accrual is undone: AR is flat and the revenue went back.
    expect(await receivableBalance()).toBe(0);

    const read = await invoices.findOne(invoice.id, workspaceId);
    expect(read.amountCredited).toBe(1120);
    expect(read.amountDue).toBe(0);
    const payable = await payableRepo.findOneByOrFail({ id: invoice.payableId as string });
    expect(Number(payable.amount)).toBe(0);
  });

  it('credits part of a part-paid invoice: what is left to pay falls', async () => {
    // Not yet due: past its due date a part-paid invoice reads overdue (#1753).
    const { invoice, payable } = await sentInvoice(1000, { dueDate: '2099-03-15' });
    await payables.addPayment(payable.id, workspaceId, userId, { amount: 500 });

    const note = await creditNotes.create(workspaceId, userId, {
      applications: [{ invoiceId: invoice.id, amount: 560 }],
    });

    expect(Number(note.total)).toBe(560);
    // Half the invoice, so half its tax comes back with it.
    expect(Number(note.taxTotal)).toBe(60);
    expect(await receivableBalance()).toBe(560);

    const read = await invoices.findOne(invoice.id, workspaceId);
    expect(read.amountPaid).toBe(500);
    expect(read.amountCredited).toBe(560);
    expect(read.amountDue).toBe(60);
    expect(read.status).toBe(InvoiceStatus.PARTIALLY_PAID);
  });

  it('refuses to void a part-paid invoice, and one a credit note is applied to', async () => {
    const paid = await sentInvoice(1000);
    await payables.addPayment(paid.payable.id, workspaceId, userId, { amount: 300 });
    const credited = await sentInvoice(1000);
    await creditNotes.create(workspaceId, userId, {
      applications: [{ invoiceId: credited.invoice.id, amount: 200 }],
    });

    for (const { invoice } of [paid, credited]) {
      expect(await errorOf(invoices.void(invoice.id, workspaceId, userId))).toMatchObject({
        status: 409,
        code: 'INVOICE_NOT_VOIDABLE',
      });
      expect((await invoices.findOne(invoice.id, workspaceId)).status).not.toBe(InvoiceStatus.VOID);
    }
  });

  describe('what the invoice and its receivable say after a credit note (#1749)', () => {
    const notDue = { taxRateId: null, dueDate: '2099-03-15' };

    it('counts a credit on an unpaid invoice in what is still due', async () => {
      const { invoice } = await sentInvoice(246, notDue);
      await creditNotes.create(workspaceId, userId, {
        applications: [{ invoiceId: invoice.id, amount: 46 }],
      });

      const read = await invoices.findOne(invoice.id, workspaceId);

      expect(read).toMatchObject({ amountCredited: 46, amountDue: 200, amountOwedBack: 0 });
    });

    it('says what is owed back when a credit follows the full payment, never a negative due', async () => {
      const { invoice, payable } = await sentInvoice(615, notDue);
      await payables.addPayment(payable.id, workspaceId, userId, { amount: 615 });
      await creditNotes.create(workspaceId, userId, {
        applications: [{ invoiceId: invoice.id, amount: 123 }],
      });

      const [read, listed] = await Promise.all([
        invoices.findOne(invoice.id, workspaceId),
        invoices.findAll(workspaceId, {}),
      ]);

      expect(read).toMatchObject({ amountPaid: 615, amountCredited: 123, amountDue: 0, amountOwedBack: 123 });
      expect(listed.data[0]).toMatchObject({ amountDue: 0, amountOwedBack: 123 });
    });

    it('counts as received what came in, not the receivable the credit lowered', async () => {
      const { invoice, payable } = await sentInvoice(615, notDue);
      await payables.addPayment(payable.id, workspaceId, userId, { amount: 615 });
      await creditNotes.create(workspaceId, userId, {
        applications: [{ invoiceId: invoice.id, amount: 123 }],
      });

      const summary = await payables.getSummary(workspaceId, PayableDirection.RECEIVABLE);
      const bill = await payableRepo.findOneByOrFail({ id: payable.id });

      // The receivable still says what is owed after the credit: the ledger and ageing read it.
      expect(Number(bill.amount)).toBe(492);
      expect(Number(bill.paidAmount)).toBe(615);
      expect(summary.paidTotal).toBe(615);
      expect(summary.paidThisMonth).toBe(615);
      // None of the 615 is in an account yet, and 123 of it is owed back: both said beside it.
      expect(summary.unbookedTotal).toBe(615);
      expect(summary.overpaidTotal).toBe(123);
    });

    it('names what is owed back when a credit goes past what was still due', async () => {
      const { invoice, payable } = await sentInvoice(246, notDue);
      await payables.addPayment(payable.id, workspaceId, userId, { amount: 220 });
      await creditNotes.create(workspaceId, userId, {
        applications: [{ invoiceId: invoice.id, amount: 46 }],
      });

      const summary = await payables.getSummary(workspaceId, PayableDirection.RECEIVABLE);

      expect(summary).toMatchObject({ paidTotal: 220, unbookedTotal: 220, overpaidTotal: 20 });
    });

    it('converts what is owed back at the rates of the payments it came from', async () => {
      const draft = await invoices.create(workspaceId, {
        clientId,
        issueDate: '2026-03-01',
        dueDate: '2099-03-15',
        currency: 'JPY',
        lineItems: [{ description: 'Wireless Buds', quantity: 1, unitPrice: 10000 }],
      });
      const invoice = await invoices.send(draft.id, workspaceId, userId);
      const payableId = invoice.payableId as string;
      await payables.addPayment(payableId, workspaceId, userId, { amount: 5000, paidOn: '2026-11-10' });
      await payables.addPayment(payableId, workspaceId, userId, { amount: 5000, paidOn: '2026-12-10' });
      await creditNotes.create(workspaceId, userId, {
        applications: [{ invoiceId: invoice.id, amount: 3000 }],
      });

      const summary = await payables.getSummary(workspaceId, PayableDirection.RECEIVABLE);

      // 5000 × 0.006 + 5000 × 0.007 = 65 came in; 3000 of the 10000 is owed back: 65 × 0.3.
      expect(summary.paidTotal).toBeCloseTo(65, 6);
      expect(summary.overpaidTotal).toBeCloseTo(19.5, 6);
    });

    it('says an invoice was credited in full only when its credit notes took all of it', async () => {
      const credited = await sentInvoice(246, notDue);
      await creditNotes.create(workspaceId, userId, {
        applications: [{ invoiceId: credited.invoice.id, amount: 246 }],
      });
      const partly = await sentInvoice(100, notDue);
      await creditNotes.create(workspaceId, userId, {
        applications: [{ invoiceId: partly.invoice.id, amount: 40 }],
      });
      // Set to 0 and paid by hand, with no credit note: nothing was credited.
      const byHand = await payableRepo.save(
        payableRepo.create({
          workspaceId,
          createdById: userId,
          vendor: 'Member One',
          amount: 0,
          currency: 'EUR',
          direction: PayableDirection.RECEIVABLE,
          status: PayableStatus.PAID,
        }),
      );

      const { data } = await payables.findAll(workspaceId, {
        direction: 'receivable',
        page: 1,
        limit: 20,
      } as never);
      const rowOf = (id: string) => data.find(item => item.id === id) as { creditedInFull?: boolean };

      expect(rowOf(credited.payable.id).creditedInFull).toBe(true);
      expect(rowOf(partly.payable.id).creditedInFull).toBeFalsy();
      expect(rowOf(byHand.id).creditedInFull).toBeFalsy();
    });

    /** The list row of one receivable, as the receive page reads it. */
    async function listRow(payableId: string) {
      const { data } = await payables.findAll(workspaceId, {
        direction: 'receivable',
        page: 1,
        limit: 20,
      } as never);
      return data.find(item => item.id === payableId) as Payable & { creditedInFull?: boolean };
    }

    // The row and the Received card owe back what the invoice page does, whatever the receivable
    // was edited to: not what came in past the receivable's own amount (#1749).
    it('owes back nothing on the row or the card for a receivable edited down after payment', async () => {
      const { invoice, payable } = await sentInvoice(246, notDue);
      await payables.addPayment(payable.id, workspaceId, userId, { amount: 246 });
      await payables.update(payable.id, workspaceId, userId, { amount: 200 });

      const page = await invoices.findOne(invoice.id, workspaceId);
      const row = (await listRow(payable.id)) as Payable & { invoiceOwedBack?: number };
      const summary = await payables.getSummary(workspaceId, PayableDirection.RECEIVABLE);

      expect(page.amountOwedBack).toBe(0);
      expect(row.invoiceOwedBack).toBe(page.amountOwedBack);
      expect(summary.overpaidTotal).toBe(0);
    });

    it('owes back on the row and the card what a credit note after an edit left the invoice owing', async () => {
      const { invoice, payable } = await sentInvoice(246, notDue);
      await payables.update(payable.id, workspaceId, userId, { amount: 240 });
      await payables.addPayment(payable.id, workspaceId, userId, { amount: 240 });
      await creditNotes.create(workspaceId, userId, {
        applications: [{ invoiceId: invoice.id, amount: 50 }],
      });

      const page = await invoices.findOne(invoice.id, workspaceId);
      const row = (await listRow(payable.id)) as Payable & { invoiceOwedBack?: number };
      const summary = await payables.getSummary(workspaceId, PayableDirection.RECEIVABLE);

      // 240 paid + 50 credited − 246 = 44, all of it caused by the credit note.
      expect(page.amountOwedBack).toBe(44);
      expect(row.invoiceOwedBack).toBe(44);
      expect(summary.overpaidTotal).toBe(44);
    });

    it('owes back on the row and the card no more than the credit when more came in than invoiced', async () => {
      const uncredited = await sentInvoice(246, notDue);
      await payables.update(uncredited.payable.id, workspaceId, userId, { amount: 300 });
      await payables.addPayment(uncredited.payable.id, workspaceId, userId, { amount: 300 });
      const credited = await sentInvoice(246, notDue);
      await payables.update(credited.payable.id, workspaceId, userId, { amount: 300 });
      await payables.addPayment(credited.payable.id, workspaceId, userId, { amount: 300 });
      await creditNotes.create(workspaceId, userId, {
        applications: [{ invoiceId: credited.invoice.id, amount: 10 }],
      });

      const rowOf = async (id: string) =>
        ((await listRow(id)) as Payable & { invoiceOwedBack?: number }).invoiceOwedBack;
      const summary = await payables.getSummary(workspaceId, PayableDirection.RECEIVABLE);

      // 300 paid + 10 credited − 246 = 64 past the total, of which only the 10 credited is owed back.
      expect(await rowOf(uncredited.payable.id)).toBe(0);
      expect(await rowOf(credited.payable.id)).toBe(10);
      expect(summary.overpaidTotal).toBe(10);
    });

    it('counts nothing owed back on the card while the receivable is still part paid', async () => {
      const { invoice, payable } = await sentInvoice(246, notDue);
      await payables.update(payable.id, workspaceId, userId, { amount: 300 });
      await payables.addPayment(payable.id, workspaceId, userId, { amount: 250 });
      await creditNotes.create(workspaceId, userId, {
        applications: [{ invoiceId: invoice.id, amount: 10 }],
      });

      const summary = await payables.getSummary(workspaceId, PayableDirection.RECEIVABLE);

      expect((await listRow(payable.id)).status).toBe(PayableStatus.PARTIALLY_PAID);
      expect(summary.overpaidTotal).toBe(0);
    });

    it("reads no other workspace's invoices for what is owed back", async () => {
      const { invoice, payable } = await sentInvoice(246, notDue);
      await payables.addPayment(payable.id, workspaceId, userId, { amount: 246 });
      await creditNotes.create(workspaceId, userId, {
        applications: [{ invoiceId: invoice.id, amount: 50 }],
      });

      const own = await invoiceOwedBack(dataSource.manager, workspaceId, [payable.id]);
      const other = await invoiceOwedBack(dataSource.manager, randomUUID(), [payable.id]);
      const otherAll = await invoiceOwedBack(dataSource.manager, randomUUID());

      expect(own.get(payable.id)).toBe(50);
      expect(other.size).toBe(0);
      expect(otherAll.size).toBe(0);
    });

    it("claims no credit for an invoice's receivable set to zero by hand", async () => {
      const { payable } = await sentInvoice(100, notDue);
      await payableRepo.update(payable.id, { amount: 0, status: PayableStatus.PAID });

      expect((await listRow(payable.id)).creditedInFull).toBeFalsy();
    });

    it('keeps what came in on an invoice paid and then credited in full, not "credited in full"', async () => {
      const paidAll = await sentInvoice(100, notDue);
      await payables.addPayment(paidAll.payable.id, workspaceId, userId, { amount: 100 });
      await creditNotes.create(workspaceId, userId, {
        applications: [{ invoiceId: paidAll.invoice.id, amount: 100 }],
      });
      const paidPart = await sentInvoice(100, notDue);
      await payables.addPayment(paidPart.payable.id, workspaceId, userId, { amount: 30 });
      await creditNotes.create(workspaceId, userId, {
        applications: [{ invoiceId: paidPart.invoice.id, amount: 100 }],
      });

      expect(await listRow(paidAll.payable.id)).toMatchObject({ paidAmount: '100.00' });
      expect((await listRow(paidAll.payable.id)).creditedInFull).toBeFalsy();
      expect((await listRow(paidPart.payable.id)).creditedInFull).toBeFalsy();
    });

    it('stops saying "credited in full" once the receivable is edited back up', async () => {
      const { invoice, payable } = await sentInvoice(100, notDue);
      await creditNotes.create(workspaceId, userId, {
        applications: [{ invoiceId: invoice.id, amount: 100 }],
      });
      await payables.update(payable.id, workspaceId, userId, { amount: 60 } as never);

      const row = await listRow(payable.id);
      expect(row.status).not.toBe(PayableStatus.PAID);
      expect(row.creditedInFull).toBeFalsy();
    });

    it("marks only the given workspace's rows", async () => {
      const { invoice, payable } = await sentInvoice(100, notDue);
      await creditNotes.create(workspaceId, userId, {
        applications: [{ invoiceId: invoice.id, amount: 100 }],
      });
      const rowFor = async (workspace: string) => {
        const bill = await payableRepo.findOneByOrFail({ id: payable.id });
        await stampCreditedInFull(dataSource.manager, workspace, [bill]);
        return (bill as Payable & { creditedInFull?: boolean }).creditedInFull;
      };

      expect(await rowFor(randomUUID())).toBeUndefined();
      expect(await rowFor(workspaceId)).toBe(true);
    });

    it('marks only a receivable settled at zero with nothing paid, each condition on its own', async () => {
      const { invoice, payable } = await sentInvoice(100, notDue);
      await creditNotes.create(workspaceId, userId, {
        applications: [{ invoiceId: invoice.id, amount: 100 }],
      });
      const credited = await payableRepo.findOneByOrFail({ id: payable.id });
      const flagOf = async (changes: Partial<Payable>) => {
        const bill = payableRepo.create({ ...credited, ...changes });
        await stampCreditedInFull(dataSource.manager, workspaceId, [bill]);
        return (bill as Payable & { creditedInFull?: boolean }).creditedInFull;
      };

      expect(await flagOf({})).toBe(true);
      expect(await flagOf({ status: PayableStatus.ARCHIVED })).toBeUndefined();
      expect(await flagOf({ amount: 60 })).toBeUndefined();
      expect(await flagOf({ paidAmount: 30 })).toBeUndefined();
      expect(await flagOf({ direction: PayableDirection.PAYABLE })).toBeUndefined();
    });

    it('never takes a receivable below zero when a credit note goes past it', async () => {
      const { invoice, payable } = await sentInvoice(100, notDue);
      await payables.update(payable.id, workspaceId, userId, { amount: 50 } as never);
      const note = await creditNotes.create(workspaceId, userId, {
        applications: [{ invoiceId: invoice.id, amount: 100 }],
      });

      const bill = await payableRepo.findOneByOrFail({ id: payable.id });
      expect(Number(bill.amount)).toBe(0);
      expect(bill.status).toBe(PayableStatus.PAID);
      expect(await listRow(payable.id)).toMatchObject({ amount: '0.00', paidAmount: '0.00' });
      const summary = await payables.getSummary(workspaceId, PayableDirection.RECEIVABLE);
      expect(summary).toMatchObject({ toPay: 0, overdue: 0, paidTotal: 0, overpaidTotal: 0 });

      // Voiding adds the whole credit back: the receivable asks the invoice's 100 again, not the
      // 50 it was edited to by hand (that drift is #2131).
      await creditNotes.void(note.id, workspaceId, userId);
      const reopened = await payableRepo.findOneByOrFail({ id: payable.id });
      expect(Number(reopened.amount)).toBe(100);
      expect(reopened.status).not.toBe(PayableStatus.PAID);
    });
  });

  describe("the client's share link (#1750)", () => {
    // Not yet due, so the status is about the money, not the date.
    const notDue = { taxRateId: null, dueDate: '2099-03-15' };

    it('shows a part payment and what is still owed, with the part-paid status', async () => {
      const { invoice, payable } = await sentInvoice(12.3, notDue);
      await payables.addPayment(payable.id, workspaceId, userId, { amount: 5 });

      const view = await publicInvoices.view(invoice.shareToken as string);

      expect(view.status).toBe('partially_paid');
      expect(view.total).toBe('12.30');
      expect(view).toMatchObject({ amountPaid: '5.00', amountCredited: '0.00', amountDue: '7.30' });
    });

    it('takes an issued credit note off what is owed', async () => {
      const { invoice } = await sentInvoice(246, notDue);
      await creditNotes.create(workspaceId, userId, {
        applications: [{ invoiceId: invoice.id, amount: 46 }],
      });

      const view = await publicInvoices.view(invoice.shareToken as string);

      expect(view.total).toBe('246.00');
      expect(view).toMatchObject({ amountPaid: '0.00', amountCredited: '46.00', amountDue: '200.00' });
      // Nothing was paid: still awaiting payment, of the smaller amount.
      expect(view.status).toBe('sent');
    });

    it('says paid, with nothing due, once the rest arrives', async () => {
      const { invoice, payable } = await sentInvoice(12.3, notDue);
      await payables.addPayment(payable.id, workspaceId, userId, { amount: 5 });
      await payables.addPayment(payable.id, workspaceId, userId, { amount: 7.3 });

      const view = await publicInvoices.view(invoice.shareToken as string);

      expect(view.status).toBe('paid');
      expect(view).toMatchObject({ amountPaid: '12.30', amountDue: '0.00', amountOwedBack: '0.00' });
    });

    it('words a credit on a paid invoice as owed back, never as a negative amount due', async () => {
      const { invoice, payable } = await sentInvoice(246, notDue);
      await payables.addPayment(payable.id, workspaceId, userId, { amount: 246 });
      await creditNotes.create(workspaceId, userId, {
        applications: [{ invoiceId: invoice.id, amount: 46 }],
      });

      const view = await publicInvoices.view(invoice.shareToken as string);

      expect(view).toMatchObject({
        status: 'paid',
        amountPaid: '246.00',
        amountCredited: '46.00',
        amountDue: '0.00',
        amountOwedBack: '46.00',
      });
    });

    it('owes back what a part payment and a larger credit together pay past the total', async () => {
      const { invoice, payable } = await sentInvoice(246, notDue);
      await payables.addPayment(payable.id, workspaceId, userId, { amount: 200 });
      await creditNotes.create(workspaceId, userId, {
        applications: [{ invoiceId: invoice.id, amount: 100 }],
      });

      const view = await publicInvoices.view(invoice.shareToken as string);

      expect(view).toMatchObject({
        amountPaid: '200.00',
        amountCredited: '100.00',
        amountDue: '0.00',
        amountOwedBack: '54.00',
      });
    });

    it.each([240, 300])(
      'asks for nothing and promises nothing back once a receivable edited to %i is settled',
      async asked => {
        const { invoice, payable } = await sentInvoice(246, notDue);
        await payables.update(payable.id, workspaceId, userId, { amount: asked });
        await payables.addPayment(payable.id, workspaceId, userId, { amount: asked });

        const view = await publicInvoices.view(invoice.shareToken as string);

        expect(view).toMatchObject({ status: 'paid', amountDue: '0.00', amountOwedBack: '0.00' });
      },
    );

    it('owes back no more than the credit note when more was asked for than invoiced', async () => {
      const { invoice, payable } = await sentInvoice(246, notDue);
      await payables.update(payable.id, workspaceId, userId, { amount: 300 });
      await payables.addPayment(payable.id, workspaceId, userId, { amount: 300 });
      await creditNotes.create(workspaceId, userId, {
        applications: [{ invoiceId: invoice.id, amount: 10 }],
      });

      const view = await publicInvoices.view(invoice.shareToken as string);

      expect(view).toMatchObject({ amountDue: '0.00', amountOwedBack: '10.00' });
    });

    // The owner's page reads the same figures as the link (#1749): no amount due on a paid
    // invoice, no money owed back that no credit note caused.
    it('gives the invoice page the same figures after the receivable was edited by hand', async () => {
      const settled = await sentInvoice(246, notDue);
      await payables.update(settled.payable.id, workspaceId, userId, { amount: 240 });
      await payables.addPayment(settled.payable.id, workspaceId, userId, { amount: 240 });
      const credited = await sentInvoice(246, notDue);
      await payables.update(credited.payable.id, workspaceId, userId, { amount: 300 });
      await payables.addPayment(credited.payable.id, workspaceId, userId, { amount: 300 });
      await creditNotes.create(workspaceId, userId, {
        applications: [{ invoiceId: credited.invoice.id, amount: 10 }],
      });

      expect(await invoices.findOne(settled.invoice.id, workspaceId)).toMatchObject({
        status: InvoiceStatus.PAID,
        amountDue: 0,
        amountOwedBack: 0,
      });
      expect(await invoices.findOne(credited.invoice.id, workspaceId)).toMatchObject({
        amountDue: 0,
        amountOwedBack: 10,
      });
      const { data } = await invoices.findAll(workspaceId, {});
      expect(data.find(row => row.id === credited.invoice.id)).toMatchObject({ amountOwedBack: 10 });
    });

    it('withdraws an invoice voided while the page was loading', async () => {
      const { invoice } = await sentInvoice(246, notDue);
      const owner = await invoices.findOne(invoice.id, workspaceId);
      const read = vi
        .spyOn(invoices, 'findOne')
        .mockResolvedValueOnce(Object.assign(owner, { status: InvoiceStatus.VOID }));

      await expect(publicInvoices.view(invoice.shareToken as string)).rejects.toThrow(
        NotFoundException,
      );
      read.mockRestore();
    });

    it('agrees with the invoice page on every figure', async () => {
      const { invoice, payable } = await sentInvoice(1000, { dueDate: '2099-03-15' });
      await payables.addPayment(payable.id, workspaceId, userId, { amount: 500 });
      await creditNotes.create(workspaceId, userId, {
        applications: [{ invoiceId: invoice.id, amount: 560 }],
      });

      const [owner, view] = await Promise.all([
        invoices.findOne(invoice.id, workspaceId),
        publicInvoices.view(invoice.shareToken as string),
      ]);

      expect(view.status).toBe(owner.status);
      expect(Number(view.amountPaid)).toBe(owner.amountPaid);
      expect(Number(view.amountCredited)).toBe(owner.amountCredited);
      expect(Number(view.amountDue)).toBe(owner.amountDue);
    });
  });

  it('voids the invoice once its credit note is voided', async () => {
    const { invoice } = await sentInvoice(1000);
    const note = await creditNotes.create(workspaceId, userId, {
      applications: [{ invoiceId: invoice.id, amount: 200 }],
    });

    await creditNotes.void(note.id, workspaceId, userId);
    const voided = await invoices.void(invoice.id, workspaceId, userId);

    expect(voided.status).toBe(InvoiceStatus.VOID);
  });

  it('never leaves a payment on a voided invoice when both arrive at once', async () => {
    for (let round = 0; round < 5; round += 1) {
      const { invoice, payable } = await sentInvoice(1000);
      await Promise.allSettled([
        payables.addPayment(payable.id, workspaceId, userId, { amount: 300 }),
        invoices.void(invoice.id, workspaceId, userId),
      ]);

      const after = await invoices.findOne(invoice.id, workspaceId);
      const bill = await payableRepo.findOneByOrFail({ id: payable.id });
      // Either the payment won and the void was refused, or the void won first.
      if (after.status === InvoiceStatus.VOID) {
        expect(Number(bill.paidAmount)).toBe(0);
      } else {
        expect(Number(bill.paidAmount)).toBe(300);
      }
    }
  });

  it('closes a part-paid invoice when the credit covers the rest', async () => {
    const { invoice, payable } = await sentInvoice(1000);
    await payables.addPayment(payable.id, workspaceId, userId, { amount: 600 });

    await creditNotes.create(workspaceId, userId, {
      applications: [{ invoiceId: invoice.id, amount: 520 }],
    });

    const read = await invoices.findOne(invoice.id, workspaceId);
    expect(read.amountDue).toBe(0);
    // Nothing more is owed, so the invoice reads paid without another payment.
    expect(read.status).toBe(InvoiceStatus.PAID);
    const settled = await payableRepo.findOneByOrFail({ id: payable.id });
    expect(settled.status).toBe(PayableStatus.PAID);
    expect(Number(settled.amount)).toBe(600);
    // Webhooks hear of it as of any other payment that closes an invoice.
    expect(eventEmitter.emit).toHaveBeenCalledWith(
      'payable.paid',
      expect.objectContaining({
        workspaceId,
        payableId: payable.id,
        direction: 'receivable',
        source: 'invoice',
        amount: 600,
      }),
    );
  });

  it('covers three invoices of one client with one note', async () => {
    const first = await sentInvoice(100, { taxRateId: null });
    const second = await sentInvoice(200, { taxRateId: null });
    const third = await sentInvoice(300, { taxRateId: null });

    const note = await creditNotes.create(workspaceId, userId, {
      applications: [
        { invoiceId: first.invoice.id },
        { invoiceId: second.invoice.id, amount: 50 },
        { invoiceId: third.invoice.id },
      ],
    });

    const full = await creditNotes.findOne(note.id, workspaceId);
    expect(Number(full.total)).toBe(450);
    expect(
      full.applications
        .map(application => Number(application.amount))
        .sort((left, right) => left - right),
    ).toEqual([50, 100, 300]);
    // Each line says which invoice it came off.
    expect(full.lineItems.map(line => line.description)).toEqual([
      `${first.invoice.invoiceNumber}: Consulting`,
      `${second.invoice.invoiceNumber}: Consulting`,
      `${third.invoice.invoiceNumber}: Consulting`,
    ]);
    expect((await invoices.findOne(second.invoice.id, workspaceId)).amountDue).toBe(150);
  });

  it('refuses more than the invoice can carry, twice over', async () => {
    const { invoice } = await sentInvoice(100, { taxRateId: null });

    expect(await errorOf(
      creditNotes.create(workspaceId, userId, {
        applications: [{ invoiceId: invoice.id, amount: 150 }],
      }),
    )).toEqual({ status: 400, code: 'CREDIT_NOTE_EXCEEDS_INVOICE' });

    await creditNotes.create(workspaceId, userId, {
      applications: [{ invoiceId: invoice.id, amount: 60 }],
    });
    // 40 left after the first note: a second one for the full amount is refused.
    expect(await errorOf(
      creditNotes.create(workspaceId, userId, {
        applications: [{ invoiceId: invoice.id, amount: 60 }],
      }),
    )).toEqual({ status: 400, code: 'CREDIT_NOTE_EXCEEDS_INVOICE' });

    await creditNotes.create(workspaceId, userId, {
      applications: [{ invoiceId: invoice.id }],
    });
    expect((await invoices.findOne(invoice.id, workspaceId)).amountDue).toBe(0);
  });

  /** A sent, tax-free invoice of the given lines. */
  async function sentLines(
    lineItems: Array<{ quantity: number; unitPrice: number; taxRateId?: string }>,
    pricesIncludeTax = false,
  ): Promise<Invoice> {
    const draft = await invoices.create(workspaceId, {
      clientId,
      issueDate: '2026-03-01',
      dueDate: '2026-03-15',
      pricesIncludeTax,
      lineItems: lineItems.map(line => ({ description: 'Wireless Buds', ...line })),
    });
    return invoices.send(draft.id, workspaceId, userId);
  }

  it('credits part of a large batch at the amount asked, not a rounded unit price (#617)', async () => {
    const batch = await sentLines([{ quantity: 1000, unitPrice: 0.5 }]);
    const asked = 125;

    const note = await creditNotes.create(workspaceId, userId, {
      applications: [{ invoiceId: batch.id, amount: asked }],
    });

    expect(Number(note.total)).toBe(asked);
    expect((await invoices.findOne(batch.id, workspaceId)).amountDue).toBe(500 - asked);

    const cheap = await sentLines([{ quantity: 5000, unitPrice: 0.02 }]);
    for (const amount of [10, 30]) {
      const small = await creditNotes.create(workspaceId, userId, {
        applications: [{ invoiceId: cheap.id, amount }],
      });
      expect(Number(small.total)).toBe(amount);
    }
  });

  it('never credits more than is left: two notes add up to the invoice (#617)', async () => {
    const invoice = await sentLines([
      { quantity: 5000, unitPrice: 0.03 },
      { quantity: 1, unitPrice: 50 },
    ]);

    const first = await creditNotes.create(workspaceId, userId, {
      applications: [{ invoiceId: invoice.id, amount: 80 }],
    });
    const rest = await creditNotes.create(workspaceId, userId, {
      applications: [{ invoiceId: invoice.id }],
    });

    expect(Number(first.total)).toBe(80);
    expect(Number(first.total) + Number(rest.total)).toBeCloseTo(200, 2);
    const read = await invoices.findOne(invoice.id, workspaceId);
    expect(read.amountCredited).toBe(200);
    expect(read.amountDue).toBe(0);
    const payable = await payableRepo.findOneByOrFail({ id: invoice.payableId as string });
    expect(Number(payable.amount)).toBe(0);
  });

  it('credits small lines in two notes that add up to the invoice exactly (#617)', async () => {
    // Rounded line by line, 0.03 of 0.35 came to 0.02 and the 0.33 left to 0.34.
    const invoice = await sentLines([
      { quantity: 1, unitPrice: 0.05 },
      { quantity: 1, unitPrice: 0.05 },
      { quantity: 1, unitPrice: 0.25 },
    ]);
    const first = await creditNotes.create(workspaceId, userId, {
      applications: [{ invoiceId: invoice.id, amount: 0.03 }],
    });

    const rest = await creditNotes.create(workspaceId, userId, {
      applications: [{ invoiceId: invoice.id }],
    });

    // The document, the ledger and the receivable all carry the one amount.
    expect([Number(first.total), Number(rest.total)]).toEqual([0.03, 0.32]);
    expect(await receivableBalance()).toBe(0);
    const read = await invoices.findOne(invoice.id, workspaceId);
    expect(read.amountCredited).toBe(0.35);
    const payable = await payableRepo.findOneByOrFail({ id: invoice.payableId as string });
    expect(Number(payable.amount)).toBe(0);
  });

  it('credits many small lines at the amount asked, with and without tax (#617)', async () => {
    const lines = Array.from({ length: 100 }, () => ({ quantity: 1, unitPrice: 0.07 }));
    const plain = await sentLines(lines);
    const asked = 3.5;

    const note = await creditNotes.create(workspaceId, userId, {
      applications: [{ invoiceId: plain.id, amount: asked }],
    });

    expect(Number(note.total)).toBe(asked);

    const taxed = await sentInvoice(1000);
    const taxedNote = await creditNotes.create(workspaceId, userId, {
      applications: [{ invoiceId: taxed.invoice.id, amount: 333.33 }],
    });
    expect(Math.abs(Number(taxedNote.total) - 333.33)).toBeLessThanOrEqual(0.01);
    expect(Number(taxedNote.total)).toBeLessThanOrEqual(333.33);
  });

  it("never credits more than asked when each line's tax rounds up (#617)", async () => {
    // Three 0.10 lines at 12%: scaled to 0.06 each, their tax rounds to 0.01 apiece.
    const invoice = await sentLines(
      Array.from({ length: 3 }, () => ({ quantity: 1, unitPrice: 0.1, taxRateId: vatRateId })),
    );

    const note = await creditNotes.create(workspaceId, userId, {
      applications: [{ invoiceId: invoice.id, amount: 0.2 }],
    });

    expect(Number(note.total)).toBeLessThanOrEqual(0.2);
    expect(Number(note.total)).toBeGreaterThanOrEqual(0.19);
  });

  it('copies the lines as they are when a whole invoice is credited', async () => {
    const invoice = await sentLines([{ quantity: 1000, unitPrice: 0.5 }]);

    const note = await creditNotes.create(workspaceId, userId, {
      applications: [{ invoiceId: invoice.id }],
    });

    const [line] = await dataSource.query(
      'SELECT quantity::float AS quantity, unit_price::float AS "unitPrice" FROM credit_note_line_items WHERE credit_note_id = $1',
      [note.id],
    );
    expect(line).toEqual({ quantity: 1000, unitPrice: 0.5 });
  });

  it('refuses a note mixing invoices with tax included and without (#617)', async () => {
    const gross = await sentLines([{ quantity: 1, unitPrice: 119 }], true);
    const net = await sentLines([{ quantity: 1, unitPrice: 100 }]);

    expect(await errorOf(
      creditNotes.create(workspaceId, userId, {
        applications: [{ invoiceId: gross.id }, { invoiceId: net.id }],
      }),
    )).toEqual({ status: 400, code: 'CREDIT_NOTE_MIXED_TAX_MODES' });
  });

  it('refuses one note over yen invoices of whole and of hundredth units', async () => {
    const yen = async (): Promise<Invoice> => {
      const draft = await invoices.create(workspaceId, {
        clientId,
        issueDate: '2026-03-01',
        dueDate: '2026-03-15',
        currency: 'JPY',
        lineItems: [{ description: 'Wireless Buds', quantity: 1, unitPrice: 1000 }],
      });
      return invoices.send(draft.id, workspaceId, userId);
    };
    const whole = await yen();
    const older = await yen();
    await dataSource.query('UPDATE invoices SET pricing_version = 2 WHERE id = $1', [older.id]);

    expect(await errorOf(
      creditNotes.create(workspaceId, userId, {
        applications: [{ invoiceId: whole.id }, { invoiceId: older.id }],
      }),
    )).toEqual({ status: 400, code: 'CREDIT_NOTE_MIXED_PRICING' });
  });

  it('never credits a whole-yen invoice above the amount asked, with many small lines', async () => {
    const draft = await invoices.create(workspaceId, {
      clientId,
      issueDate: '2026-03-01',
      dueDate: '2026-03-15',
      currency: 'JPY',
      lineItems: [3, 7, 11, 13].map(price => ({
        description: 'Wireless Buds',
        quantity: 1,
        unitPrice: price * 100 + 5,
      })),
    });
    const sent = await invoices.send(draft.id, workspaceId, userId);
    const asked = 1000;

    const note = await creditNotes.create(workspaceId, userId, {
      applications: [{ invoiceId: sent.id, amount: asked }],
    });

    expect(Number(note.total)).toBeLessThanOrEqual(asked);
    expect(Number(note.total)).toBeGreaterThanOrEqual(asked - 4);
  });

  it('refuses a draft invoice and a mix of clients', async () => {
    const draft = await invoices.create(workspaceId, {
      clientId,
      issueDate: '2026-03-01',
      dueDate: '2026-03-15',
      lineItems: [{ description: 'Consulting', quantity: 1, unitPrice: 10 }],
    });
    expect(await errorOf(
      creditNotes.create(workspaceId, userId, { applications: [{ invoiceId: draft.id }] }),
    )).toEqual({ status: 400, code: 'CREDIT_NOTE_INVOICE_NOT_CREDITABLE' });

    const mine = await sentInvoice(100, { taxRateId: null });
    const theirs = await sentInvoice(100, { clientId: otherClientId, taxRateId: null });
    expect(await errorOf(
      creditNotes.create(workspaceId, userId, {
        applications: [{ invoiceId: mine.invoice.id }, { invoiceId: theirs.invoice.id }],
      }),
    )).toEqual({ status: 400, code: 'CREDIT_NOTE_MIXED_CLIENTS' });
  });

  it('numbers credit notes in their own sequence', async () => {
    const first = await sentInvoice(100, { taxRateId: null });
    const second = await sentInvoice(100, { taxRateId: null });

    const one = await creditNotes.create(workspaceId, userId, {
      applications: [{ invoiceId: first.invoice.id }],
    });
    const two = await creditNotes.create(workspaceId, userId, {
      applications: [{ invoiceId: second.invoice.id }],
    });

    // Numbered from the credit-note counter, not from the invoice one: the two
    // sequences run side by side and each step is one.
    const numberOf = (note: CreditNote) => Number(note.creditNoteNumber?.replace('CN-', ''));
    expect(numberOf(two)).toBe(numberOf(one) + 1);
    expect(first.invoice.invoiceNumber).toMatch(/^INV-\d+$/);
  });

  it('voiding a note puts the money back on the invoice and reverses the entry', async () => {
    const { invoice } = await sentInvoice(1000);
    const note = await creditNotes.create(workspaceId, userId, {
      applications: [{ invoiceId: invoice.id }],
    });
    expect(await receivableBalance()).toBe(0);

    const voided = await creditNotes.void(note.id, workspaceId, userId);

    expect(voided.status).toBe(CreditNoteStatus.VOID);
    // The debt is back, and so is the accrual.
    expect(await receivableBalance()).toBe(1120);
    const read = await invoices.findOne(invoice.id, workspaceId);
    expect(read.amountCredited).toBe(0);
    expect(read.amountDue).toBe(1120);
    expect(await errorOf(creditNotes.void(note.id, workspaceId, userId))).toEqual({
      status: 409,
      code: 'CREDIT_NOTE_ALREADY_VOID',
    });
  });

  it('renders a document naming the invoice it credits', async () => {
    const { invoice } = await sentInvoice(1000);
    const note = await creditNotes.create(workspaceId, userId, {
      applications: [{ invoiceId: invoice.id }],
      reason: 'Goods returned',
    });

    const { fileName, data } = await creditNotes.getPdf(note.id, workspaceId);
    const text = (await parsePdf(data)).text;

    expect(fileName).toBe(`${note.creditNoteNumber}.pdf`);
    expect(text).toContain('Credit note');
    expect(text).toContain(String(note.creditNoteNumber));
    expect(text).toContain(`Credit for invoice ${invoice.invoiceNumber}`);
    expect(text).toContain('Goods returned');
    expect(text).toContain('1120.00 EUR');
  });

  it('books the mirror of the invoice: revenue and tax back, receivables down', async () => {
    const { invoice } = await sentInvoice(1000);
    const note = await creditNotes.create(workspaceId, userId, {
      applications: [{ invoiceId: invoice.id }],
    });

    const lines = await dataSource
      .getRepository(JournalLine)
      .find({ where: { entryId: note.journalEntryId as string }, order: { lineNo: 'ASC' } });
    const byAccount = await dataSource.query(
      `SELECT account."code", line."base_debit"::numeric(15,2)::text AS debit, line."base_credit"::numeric(15,2)::text AS credit
         FROM "journal_lines" line
         JOIN "ledger_accounts" account ON account."id" = line."account_id"
        WHERE line."entry_id" = $1
        ORDER BY account."code"`,
      [note.journalEntryId],
    );

    expect(lines.length).toBeGreaterThanOrEqual(3);
    expect(byAccount).toEqual([
      // Receivables credited, revenue and VAT debited: the invoice undone.
      { code: 'ASSET_RECEIVABLES', debit: '0.00', credit: '1120.00' },
      { code: 'INCOME_SALES_REVENUE', debit: '1000.00', credit: '0.00' },
      { code: 'LIABILITY_VAT_PAYABLE', debit: '120.00', credit: '0.00' },
    ]);
  });

  it('keeps the note out of the way of a workspace with no ledger', async () => {
    const plain = await dataSource
      .getRepository(Workspace)
      .save({ name: 'No ledger WS', currency: 'EUR' });
    const user = await dataSource.getRepository(User).save(
      dataSource.getRepository(User).create({
        email: `noledger-${randomUUID()}@example.com`,
        passwordHash: 'x',
        name: 'No Ledger',
        workspaceId: plain.id,
      }),
    );
    const client = await dataSource
      .getRepository(Client)
      .save({ workspaceId: plain.id, name: 'Delta', currency: 'EUR', locale: 'en' });
    // The issuer's details are per workspace, and a send refuses without them.
    await profiles.update(plain.id, {
      legalName: `${APP_NAME} Software OÜ`,
      addressLines: 'Tartu mnt 67\n10115 Tallinn',
      registrationId: '16123456',
      taxId: 'EE102345678',
    });

    const draft = await invoices.create(plain.id, {
      clientId: client.id,
      issueDate: '2026-03-01',
      dueDate: '2026-03-15',
      lineItems: [{ description: 'Work', quantity: 1, unitPrice: 50 }],
    });
    const sent = await invoices.send(draft.id, plain.id, user.id);
    const note = await creditNotes.create(plain.id, user.id, {
      applications: [{ invoiceId: sent.id }],
    });

    expect(note.journalEntryId).toBeNull();
    expect(Number(note.total)).toBe(50);
    expect((await invoices.findOne(sent.id, plain.id)).amountDue).toBe(0);
  });
});
