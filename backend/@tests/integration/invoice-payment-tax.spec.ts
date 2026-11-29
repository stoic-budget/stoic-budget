/**
 * Integration test — the VAT on an invoice's payment, against a real Postgres.
 *
 * The VAT return, the UStVA and the tax reserve are summed from transactions.
 * A payment recorded on an invoice's receivable is a transaction too, and it
 * must carry the VAT the invoice charged: a reverse-charged sale none, a 7 %
 * invoice 7 %, whatever the workspace's default rate or the row's category
 * would say. The engine assesses every new row once its insert commits
 * (`reassess`); these figures have to survive that and every later reassess.
 * And only while the row is exactly that invoice's payment: a row that pays
 * more, or comes to pay another bill too, is the engine's again.
 */
import { randomUUID } from 'node:crypto';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import { Test } from '@nestjs/testing';
import { Client as PgClient } from 'pg';
import { DataSource, In, type Repository } from 'typeorm';

import * as entityIndex from '../../src/entities';
import {
  BankName,
  Category,
  CategoryType,
  Client,
  FileType,
  Invoice,
  InvoiceLineItem,
  InvoiceStatus,
  Payable,
  PayableDirection,
  PayableMatchRejection,
  PayablePayment,
  PayableSource,
  PayableStatus,
  Statement,
  StatementStatus,
  TaxRate,
  TaxSource,
  Transaction,
  TransactionType,
  User,
  Wallet,
  Workspace,
} from '../../src/entities';
import { AuditService } from '../../src/modules/audit/audit.service';
import { ExchangeRatesService } from '../../src/modules/exchange-rates/exchange-rates.service';
import { NotificationsService } from '../../src/modules/notifications/notifications.service';
import { PayableOccurrencesService } from '../../src/modules/payables/payable-occurrences.service';
import { PayableRecurrenceService } from '../../src/modules/payables/payable-recurrence.service';
import { PayablesService } from '../../src/modules/payables/payables.service';
import { PayablesExportService } from '../../src/modules/payables/payables-export.service';
import { UnbookedPaymentsService } from '../../src/modules/payables/unbooked-payments.service';
import { TaxAssignmentService } from '../../src/modules/tax/tax-assignment.service';
import { TaxRatesService } from '../../src/modules/tax/tax-rates.service';
import { TransactionTaxSubscriber } from '../../src/modules/tax/transaction-tax.subscriber';
import { WorkspaceCurrencyService } from '../../src/modules/workspaces/workspace-currency.service';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_invoice_payment_tax_${process.pid}`;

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

describe('the VAT on an invoice payment (real Postgres)', () => {
  vi.setConfig({ testTimeout: 60_000 });
  const HOOK_TIMEOUT = 180_000;

  let dataSource: DataSource;
  let payables: PayablesService;
  let taxAssignment: TaxAssignmentService;
  let unbooked: UnbookedPaymentsService;
  let occurrences: PayableOccurrencesService;
  let txRepo: Repository<Transaction>;
  let workspaceId: string;
  let userId: string;
  let clientId: string;
  let walletId: string;
  let statementId: string;
  let salesId: string;
  const rates: Record<'standard' | 'reduced' | 'reverse', string> = {
    standard: '',
    reduced: '',
    reverse: '',
  };

  /** A sent invoice of net-priced lines, with the totals it was issued with, and its receivable. */
  async function sentInvoice(
    lines: Array<{ unitPrice: number; rate: keyof typeof rates | null }>,
    total: number,
    taxTotal: number,
  ): Promise<Payable> {
    const payable = await dataSource.getRepository(Payable).save(
      dataSource.getRepository(Payable).create({
        workspaceId,
        createdById: userId,
        direction: PayableDirection.RECEIVABLE,
        vendor: 'Client One GmbH',
        amount: total,
        currency: 'EUR',
        dueDate: new Date('2026-03-15'),
        status: PayableStatus.TO_PAY,
        source: PayableSource.INVOICE,
        comment: 'INV-1',
      }),
    );
    const invoice = await dataSource.getRepository(Invoice).save(
      dataSource.getRepository(Invoice).create({
        workspaceId,
        clientId,
        invoiceNumber: `INV-${randomUUID().slice(0, 8)}`,
        status: InvoiceStatus.SENT,
        issueDate: '2026-03-01',
        dueDate: '2026-03-15',
        currency: 'EUR',
        pricesIncludeTax: false,
        subtotal: Math.round((total - taxTotal) * 100) / 100,
        taxTotal,
        total,
        payableId: payable.id,
      }),
    );
    await dataSource.getRepository(InvoiceLineItem).save(
      lines.map((line, index) =>
        dataSource.getRepository(InvoiceLineItem).create({
          invoiceId: invoice.id,
          description: `Service ${index + 1}`,
          quantity: 1,
          unitPrice: line.unitPrice,
          taxRateId: line.rate ? rates[line.rate] : null,
          sortOrder: index,
        }),
      ),
    );
    return payable;
  }

  /** A manual receivable: no invoice behind it. */
  const plainBill = (amount: number) =>
    dataSource.getRepository(Payable).save(
      dataSource.getRepository(Payable).create({
        workspaceId,
        createdById: userId,
        direction: PayableDirection.RECEIVABLE,
        vendor: 'Client Two',
        amount,
        currency: 'EUR',
        dueDate: new Date('2026-03-15'),
        status: PayableStatus.TO_PAY,
        source: PayableSource.MANUAL,
      }),
    );

  /** A bank row of the money, assessed by the engine as an imported row is. */
  async function bankRow(amount: number, currency = 'EUR'): Promise<Transaction> {
    const row = await txRepo.save(
      txRepo.create({
        workspaceId,
        statementId,
        transactionDate: new Date('2026-03-10'),
        counterpartyName: 'CLIENT ONE GMBH',
        paymentPurpose: 'INV-1',
        currency,
        transactionType: TransactionType.INCOME,
        categoryId: salesId,
        amount,
        credit: amount,
        debit: null,
      }),
    );
    await taxAssignment.reassess(workspaceId, { ids: [row.id] });
    return row;
  }

  /** Received into the wallet, then assessed as the subscriber does once the insert commits. */
  async function receive(payable: Payable, amount: number, feeAmount?: number) {
    await payables.addPayment(payable.id, workspaceId, userId, {
      amount,
      feeAmount,
      paidOn: '2026-03-10',
      payFromWalletId: walletId,
      categoryId: salesId,
    } as never);
    return rowOf(payable);
  }

  async function rowOf(payable: Payable): Promise<Transaction> {
    const payments = await dataSource
      .getRepository(PayablePayment)
      .find({ where: { payableId: payable.id }, order: { createdAt: 'DESC' } });
    const id = payments[0].transactionId as string;
    await taxAssignment.reassess(workspaceId, { ids: [id] });
    return txRepo.findOneByOrFail({ id });
  }

  const link = (payable: Payable, row: Transaction, amount: number) =>
    payables.addPayment(payable.id, workspaceId, userId, {
      amount,
      linkedTransactionId: row.id,
    } as never);

  const stored = async (id: string) => figures(await txRepo.findOneByOrFail({ id }));

  /** What the row settles to once every assessment after the commit has run. */
  const settlesTo = (id: string, expected: Partial<ReturnType<typeof figures>>) =>
    vi.waitFor(async () => expect(await stored(id)).toMatchObject(expected), {
      // Generous: with other suites on the same server the assessment after commit can lag.
      timeout: 20_000,
      interval: 50,
    });

  /** The engine's default on a gross amount: 19 % inclusive. */
  const engine = (gross: number) => ({
    taxSource: TaxSource.DEFAULT,
    taxRateId: rates.standard,
    taxAmount: Math.round(((gross * 19) / 119) * 100) / 100,
  });

  const figures = (row: Transaction) => ({
    taxRateId: row.taxRateId,
    taxSource: row.taxSource,
    taxAmount: Number(row.taxAmount),
    taxNetAmount: Number(row.taxNetAmount),
    taxReverseCharge: row.taxReverseCharge,
    taxNotionalAmount: Number(row.taxNotionalAmount),
  });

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
        PayablesService,
        UnbookedPaymentsService,
        PayableOccurrencesService,
        PayableRecurrenceService,
        // Assesses rows once their transaction commits, as in the app.
        TransactionTaxSubscriber,
        { provide: getDataSourceToken(), useValue: dataSource },
        WorkspaceCurrencyService,
        TaxAssignmentService,
        TaxRatesService,
        { provide: AuditService, useValue: { createEvent: vi.fn() } },
        { provide: ExchangeRatesService, useValue: { getRate: vi.fn(async () => 1) } },
        { provide: NotificationsService, useValue: { createForWorkspaceMembers: vi.fn() } },
        { provide: PayablesExportService, useValue: {} },
        ...ENTITIES.map(entity => ({
          provide: getRepositoryToken(entity),
          useValue: dataSource.getRepository(entity),
        })),
      ],
    }).compile();
    payables = moduleRef.get(PayablesService);
    unbooked = moduleRef.get(UnbookedPaymentsService);
    occurrences = moduleRef.get(PayableOccurrencesService);
    moduleRef.get(TransactionTaxSubscriber);
    taxAssignment = moduleRef.get(TaxAssignmentService);
    txRepo = dataSource.getRepository(Transaction);

    // VAT-registered (the default), 19 % inclusive as the workspace's default rate.
    workspaceId = (await dataSource.getRepository(Workspace).save({ name: 'VAT WS', currency: 'EUR' }))
      .id;
    userId = (
      await dataSource.getRepository(User).save(
        dataSource.getRepository(User).create({
          email: `member-1-${randomUUID()}@example.com`,
          passwordHash: 'x',
          name: 'Member One',
          workspaceId,
        }),
      )
    ).id;
    clientId = (
      await dataSource.getRepository(Client).save({
        workspaceId,
        name: 'Client One GmbH',
        currency: 'EUR',
        email: 'billing@example.com',
      })
    ).id;
    const taxRates = dataSource.getRepository(TaxRate);
    rates.standard = (
      await taxRates.save({ workspaceId, name: 'Standard 19%', rate: 19, isDefault: true })
    ).id;
    rates.reduced = (await taxRates.save({ workspaceId, name: 'Reduced 7%', rate: 7 })).id;
    rates.reverse = (
      await taxRates.save({ workspaceId, name: 'Reverse charge', rate: 0, isReverseCharge: true })
    ).id;
    salesId = (
      await dataSource
        .getRepository(Category)
        .save({ workspaceId, userId, name: 'Sales', type: CategoryType.INCOME })
    ).id;
    walletId = (
      await dataSource
        .getRepository(Wallet)
        .save({ userId, workspaceId, name: 'Business account', currency: 'EUR' })
    ).id;
    statementId = (
      await dataSource.getRepository(Statement).save(
        dataSource.getRepository(Statement).create({
          userId,
          workspaceId,
          fileName: 'bank.pdf',
          filePath: '/tmp/bank.pdf',
          fileType: FileType.PDF,
          fileSize: 1,
          fileHash: randomUUID(),
          bankName: BankName.OTHER,
          status: StatementStatus.COMPLETED,
          currency: 'EUR',
        }),
      )
    ).id;
  }, HOOK_TIMEOUT);

  beforeEach(async () => {
    // A payment left without its money would be linked to the next case's bank row.
    for (const entity of [PayablePayment, PayableMatchRejection, InvoiceLineItem, Invoice, Payable, Transaction]) {
      await dataSource.query(`DELETE FROM "${dataSource.getMetadata(entity).tableName}"`);
    }
  });

  afterAll(async () => {
    await dataSource?.destroy();
    const admin = new PgClient({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  }, HOOK_TIMEOUT);

  it('carries no VAT on a reverse-charged sale, not the default 19 %', async () => {
    const payable = await sentInvoice([{ unitPrice: 1000, rate: 'reverse' }], 1000, 0);

    expect(figures(await receive(payable, 1000))).toEqual({
      taxRateId: rates.reverse,
      taxSource: TaxSource.PARSED,
      taxAmount: 0,
      taxNetAmount: 1000,
      taxReverseCharge: true,
      taxNotionalAmount: 0,
    });
  });

  it('carries the 7 % the invoice charged', async () => {
    const payable = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);

    expect(figures(await receive(payable, 107))).toMatchObject({
      taxRateId: rates.reduced,
      taxSource: TaxSource.PARSED,
      taxAmount: 7,
      taxNetAmount: 100,
    });
  });

  it('takes the share of the VAT a partial payment pays', async () => {
    const payable = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);

    expect(figures(await receive(payable, 53.5))).toMatchObject({ taxAmount: 3.5, taxNetAmount: 50 });
  });

  it('taxes what the client paid, not what reached the account after the fee', async () => {
    const payable = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);

    const row = await receive(payable, 107, 3);

    expect(Number(row.amount)).toBe(104);
    expect(figures(row)).toMatchObject({ taxAmount: 7, taxNetAmount: 100 });
  });

  it("puts the invoice's VAT on a matched bank row, and gives the row back when unlinked", async () => {
    const payable = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);
    const row = await bankRow(107);
    expect(figures(await txRepo.findOneByOrFail({ id: row.id }))).toMatchObject({
      taxSource: TaxSource.DEFAULT,
      taxAmount: 17.08,
    });

    await payables.addPayment(payable.id, workspaceId, userId, {
      amount: 107,
      linkedTransactionId: row.id,
    } as never);
    expect(figures(await rowOf(payable))).toMatchObject({
      taxRateId: rates.reduced,
      taxAmount: 7,
      taxNetAmount: 100,
    });

    const [payment] = await payables.listPayments(payable.id, workspaceId);
    await payables.removePayment(payable.id, payment.id, workspaceId);
    await settlesTo(row.id, engine(107));
  });

  it('puts the VAT on the bank row a payment marked without its money is linked to later', async () => {
    const payable = await sentInvoice([{ unitPrice: 101, rate: 'reduced' }], 108.07, 7.07);
    await payables.markAsPaid(payable.id, workspaceId, userId, { paidOn: '2026-03-10' } as never);
    const row = await bankRow(108.07);

    await unbooked.linkUnbooked(workspaceId);

    await taxAssignment.reassess(workspaceId, { ids: [row.id] });
    expect(figures(await txRepo.findOneByOrFail({ id: row.id }))).toMatchObject({
      taxSource: TaxSource.PARSED,
      taxAmount: 7.07,
      taxNetAmount: 101,
    });
  });

  it('leaves a row that pays two invoices at once to the engine', async () => {
    const first = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);
    const second = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);
    const row = await bankRow(214);

    await payables.allocateTransaction(workspaceId, userId, {
      transactionId: row.id,
      paidOn: '2026-03-10',
      allocations: [
        { payableId: first.id, amount: 107 },
        { payableId: second.id, amount: 107 },
      ],
    } as never);

    await settlesTo(row.id, engine(214));
  });

  it('leaves a row that pays an invoice and another bill to the engine', async () => {
    const invoice = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);
    const other = await plainBill(1000);
    const row = await bankRow(1107);

    await payables.allocateTransaction(workspaceId, userId, {
      transactionId: row.id,
      paidOn: '2026-03-10',
      allocations: [
        { payableId: invoice.id, amount: 107 },
        { payableId: other.id, amount: 1000 },
      ],
    } as never);

    await settlesTo(row.id, engine(1107));
  });

  it('leaves a row carrying more than the payment to the engine', async () => {
    const invoice = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);
    const row = await bankRow(300);

    await link(invoice, row, 107);

    await settlesTo(row.id, engine(300));
  });

  it('gives the row back when it comes to pay a second bill, and takes it again when that one leaves', async () => {
    const invoice = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);
    const other = await plainBill(50);
    const row = await bankRow(107);
    await link(invoice, row, 107);
    await settlesTo(row.id, { taxSource: TaxSource.PARSED, taxAmount: 7 });

    await link(other, row, 50);
    await settlesTo(row.id, engine(107));

    const [payment] = await payables.listPayments(other.id, workspaceId);
    await payables.removePayment(other.id, payment.id, workspaceId);
    await settlesTo(row.id, { taxSource: TaxSource.PARSED, taxRateId: rates.reduced, taxAmount: 7 });
  });

  it('sees two payments landing on one row at once, without a deadlock', async () => {
    // Fifteen rounds: two payments inserting at once each hold KEY SHARE on the
    // row through their foreign key, so a stronger lock than NO KEY UPDATE deadlocks.
    for (let round = 0; round < 15; round++) {
      const reduced = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);
      const standard = await sentInvoice([{ unitPrice: 100, rate: 'standard' }], 119, 19);
      const row = await bankRow(226);

      const results = await Promise.allSettled([link(reduced, row, 107), link(standard, row, 119)]);

      expect(results.map(result => result.status)).toEqual(['fulfilled', 'fulfilled']);
      await settlesTo(row.id, engine(226));
    }
  });

  it('never replaces a rate picked by hand, on link or on unlink', async () => {
    // 19 % on 89.92: 17.08 of VAT, which is also what the default would say.
    const invoice = await sentInvoice([{ unitPrice: 89.92, rate: 'standard' }], 107, 17.08);
    const row = await bankRow(107);
    const byHand = {
      taxRateId: rates.reduced,
      taxSource: TaxSource.MANUAL,
      taxAmount: 7,
      taxNetAmount: 100,
      taxNotionalAmount: 7,
    };
    await txRepo.update({ id: row.id }, byHand);

    await link(invoice, row, 107);
    await settlesTo(row.id, byHand);

    const [payment] = await payables.listPayments(invoice.id, workspaceId);
    await payables.removePayment(invoice.id, payment.id, workspaceId);
    await settlesTo(row.id, byHand);
  });

  it('asks again when the amount of the row is edited, both ways', async () => {
    const invoice = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);
    const row = await bankRow(107);
    await link(invoice, row, 107);
    await settlesTo(row.id, { taxSource: TaxSource.PARSED, taxAmount: 7 });

    const edited = await txRepo.findOneByOrFail({ id: row.id });
    edited.amount = 50;
    edited.credit = 50;
    await txRepo.save(edited);
    await settlesTo(row.id, engine(50));

    // Corrected back: the row is that payment again.
    edited.amount = 107;
    edited.credit = 107;
    await txRepo.save(edited);
    await settlesTo(row.id, { taxSource: TaxSource.PARSED, taxRateId: rates.reduced, taxAmount: 7 });
  });

  it('asks again when a deleted row comes back without its payment', async () => {
    const invoice = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);
    const row = await bankRow(107);
    await link(invoice, row, 107);
    await settlesTo(row.id, { taxSource: TaxSource.PARSED, taxAmount: 7 });
    const snapshot = await txRepo.findOneByOrFail({ id: row.id });

    // The delete takes the payment with it; the undo brings back only the row.
    await dataSource.getRepository(PayablePayment).delete({ transactionId: row.id });
    await dataSource.getRepository(Payable).update({ id: invoice.id }, { linkedTransactionId: null });
    await txRepo.delete({ id: row.id });
    await txRepo.save(txRepo.create({ ...snapshot }));

    await settlesTo(row.id, engine(107));
  });

  it("takes the invoice's stored tax, not its lines priced at today's rate", async () => {
    // Issued at 16 %; the rate has been edited to 19 % in place since.
    const invoice = await sentInvoice([{ unitPrice: 100, rate: 'standard' }], 116, 16);

    expect(figures(await receive(invoice, 116))).toMatchObject({ taxAmount: 16, taxNetAmount: 100 });
  });

  it("lets the payment that completes the invoice take the rest of its VAT", async () => {
    const invoice = await sentInvoice([{ unitPrice: 100, rate: 'standard' }], 119, 19);

    const parts = [];
    for (const amount of [39.67, 39.67, 39.66]) {
      parts.push(await receive(invoice, amount));
    }

    const rows = await txRepo.findBy({ id: In(parts.map(part => part.id)) });
    const tax = rows.reduce((sum, part) => sum + Math.round(Number(part.taxAmount) * 100), 0);
    expect(tax).toBe(1900);
  });

  it('leaves a row in another currency to the engine', async () => {
    const invoice = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);
    const row = await bankRow(107, 'USD');

    await link(invoice, row, 107);

    await settlesTo(row.id, engine(107));
  });

  it('gives the row back on "not this payment"', async () => {
    const invoice = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);
    const row = await bankRow(107);
    await link(invoice, row, 107);
    await settlesTo(row.id, { taxSource: TaxSource.PARSED, taxAmount: 7 });

    await occurrences.reject(invoice.id, workspaceId, userId, row.id);

    await settlesTo(row.id, engine(107));
  });

  it('leaves a mixed-rate invoice to the engine: one row holds one rate', async () => {
    const payable = await sentInvoice(
      [
        { unitPrice: 100, rate: 'standard' },
        { unitPrice: 100, rate: 'reduced' },
      ],
      226,
      26,
    );

    expect((await receive(payable, 226)).taxSource).toBe(TaxSource.DEFAULT);
  });

  it('leaves an invoice with no tax rate on its lines to the engine', async () => {
    const payable = await sentInvoice([{ unitPrice: 100, rate: null }], 100, 0);

    expect((await receive(payable, 100)).taxSource).toBe(TaxSource.DEFAULT);
  });
});
