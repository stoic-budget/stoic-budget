/**
 * Integration test — the VAT on an invoice's payment, against a real Postgres.
 *
 * The VAT return and the tax reserve are summed from transactions.
 * A payment recorded on an invoice's receivable is a transaction too, and it
 * must carry the VAT the invoice charged: a reverse-charged sale none, a 7 %
 * invoice 7 %, whatever the workspace's default rate or the row's category
 * would say. The engine assesses every new row once its insert commits
 * (`reassess`); these figures have to survive that and every later reassess.
 * The figures come from the recorded payments, rate by rate (#1127): a row
 * paying a mixed-rate invoice, or several invoices, stores their sum and the
 * return takes it apart again by rate. Only while every payment on the row is
 * an invoice's: a row that comes to pay another bill too is the engine's again.
 */
import { randomUUID } from 'node:crypto';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import { Test } from '@nestjs/testing';
import { Client as PgClient } from 'pg';
import { DataSource, In, IsNull, type QueryRunner, type Repository } from 'typeorm';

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
  TaxReturn,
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
import { TaxReserveService } from '../../src/modules/tax/tax-reserve.service';
import { TaxAssignmentService } from '../../src/modules/tax/tax-assignment.service';
import { TaxRatesService } from '../../src/modules/tax/tax-rates.service';
import { fillMissing, gapsWithoutDays, withGapLog } from '../../src/common/utils/gap-log';
import { notInFiledReturn } from '../../src/modules/tax/filed-periods';
import { applyArrivedRates } from '../../src/modules/tax/rated-invoice-rows';
import { InvoiceRateListener } from '../../src/modules/tax/invoice-rate.listener';
import { TaxReturnsService } from '../../src/modules/tax/tax-returns.service';
import { vatRowsOf } from '../../src/modules/tax/vat-parts';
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
  let taxSubscriber: TransactionTaxSubscriber;
  let rateService: { getRateOrNull: ReturnType<typeof vi.fn> };
  let unbooked: UnbookedPaymentsService;
  let occurrences: PayableOccurrencesService;
  let txRepo: Repository<Transaction>;
  let workspaceId: string;
  let userId: string;
  let clientId: string;
  let walletId: string;
  let statementId: string;
  let salesId: string;
  const rates: Record<'standard' | 'reduced' | 'reverse' | 'twenty', string> = {
    standard: '',
    reduced: '',
    reverse: '',
    twenty: '',
  };

  /** A sent invoice of net-priced lines, with the totals it was issued with, and its receivable. */
  async function sentInvoice(
    lines: Array<{ unitPrice: number; rate: keyof typeof rates | null }>,
    total: number,
    taxTotal: number,
    currency = 'EUR',
  ): Promise<Payable> {
    const payable = await dataSource.getRepository(Payable).save(
      dataSource.getRepository(Payable).create({
        workspaceId,
        createdById: userId,
        direction: PayableDirection.RECEIVABLE,
        vendor: 'Client One GmbH',
        amount: total,
        currency,
        dueDate: new Date('2026-03-15T00:00:00'),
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
        currency,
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
        dueDate: new Date('2026-03-15T00:00:00'),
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
        transactionDate: new Date('2026-03-10T00:00:00'),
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
  async function receive(payable: Payable, amount: number, feeAmount?: number, wallet = walletId) {
    await payables.addPayment(payable.id, workspaceId, userId, {
      amount,
      feeAmount,
      paidOn: '2026-03-10',
      payFromWalletId: wallet,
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

  /** The row's parts on a return: one per rate of the invoices it pays. */
  async function partsOf(id: string) {
    const row = await txRepo.findOneOrFail({
      where: { id },
      relations: { taxRate: true, category: true },
    });
    const parts = await vatRowsOf(dataSource.manager, [row]);
    return parts
      .map(({ figures: part }) => ({
        ratePercent: part.ratePercent,
        tax: part.tax,
        net: part.net,
        reverseCharge: part.reverseCharge,
      }))
      .sort((a, b) => Number(b.ratePercent) - Number(a.ratePercent));
  }

  /** The VAT return of March, in euros, at `usdRate` euros a dollar. */
  /** The day's rate the mocked exchange rates answer to the invoice parts. */
  let dayRate: number | null = 1.12;
  /** Holds the day's rate back until a test lets it through. */
  let rateGate: Promise<void> = Promise.resolve();
  /** The rate service failing, as a network error or a crash would leave it. */
  let rateFails = false;

  const returnOf = (usdRate: number | null = 1) =>
    new TaxReturnsService(
      {} as never,
      txRepo,
      { getCurrentJurisdiction: async () => ({ currency: 'EUR' }) } as never,
      { getRateOrNull: async () => usdRate } as never,
      {} as never,
      {} as never,
      {} as never,
    ).computeTotals(workspaceId, '2026-03-01', '2026-03-31');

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
        {
          provide: ExchangeRatesService,
          // The day's rate of an invoice's currency into a row's (see invoicePartsOf).
          // It reads on a pool connection of its own, as ExchangeRatesService does.
          useValue: {
            getRate: vi.fn(async () => 1),
            getRateOrNull: vi.fn(async () => {
              await dataSource.query('SELECT 1');
              await rateGate;
              if (rateFails) throw new Error('rates down');
              return dayRate;
            }),
          },
        },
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
    taxSubscriber = moduleRef.get(TransactionTaxSubscriber);
    rateService = moduleRef.get(ExchangeRatesService) as never;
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
    rates.twenty = (await taxRates.save({ workspaceId, name: 'Standard 20%', rate: 20 })).id;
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
    dayRate = 1.12;
    rateGate = Promise.resolve();
    rateFails = false;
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

  it('puts the VAT of both invoices on a row that pays two at once', async () => {
    const first = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);
    const second = await sentInvoice([{ unitPrice: 100, rate: 'standard' }], 119, 19);
    const row = await bankRow(226);

    await payables.allocateTransaction(workspaceId, userId, {
      transactionId: row.id,
      paidOn: '2026-03-10',
      allocations: [
        { payableId: first.id, amount: 107 },
        { payableId: second.id, amount: 119 },
      ],
    } as never);

    // One row, two rates: the row holds their sum and no rate, the return each rate.
    await settlesTo(row.id, {
      taxSource: TaxSource.PARSED,
      taxRateId: null,
      taxAmount: 26,
      taxNetAmount: 200,
    });
    expect(await partsOf(row.id)).toEqual([
      { ratePercent: 19, tax: 19, net: 100, reverseCharge: false },
      { ratePercent: 7, tax: 7, net: 100, reverseCharge: false },
    ]);
    await txRepo.update({ id: row.id }, { isVerified: true });
    expect(await returnOf()).toMatchObject({ outputTax: 26, inputTax: 0 });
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

  it("puts the invoice's VAT on a row carrying more than the payment, and none on the rest", async () => {
    const invoice = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);
    const row = await bankRow(300);

    await link(invoice, row, 107);

    await settlesTo(row.id, {
      taxSource: TaxSource.PARSED,
      taxRateId: rates.reduced,
      taxAmount: 7,
      taxNetAmount: 100,
    });
  });

  it('gives the row back when it comes to pay a second bill, and takes it again when that one leaves', async () => {
    const invoice = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);
    const other = await plainBill(50);
    const row = await bankRow(157);
    await link(invoice, row, 107);
    await settlesTo(row.id, { taxSource: TaxSource.PARSED, taxAmount: 7 });

    await link(other, row, 50);
    await settlesTo(row.id, engine(157));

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
      await settlesTo(row.id, { taxSource: TaxSource.PARSED, taxRateId: null, taxAmount: 26 });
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

  it('converts the VAT at the rate the bank converted the payment at, for a row in another currency', async () => {
    const invoice = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);
    // The client paid 107 EUR; the account is in dollars and got 117.70.
    const row = await bankRow(117.7, 'USD');

    await payables.markAsPaid(invoice.id, workspaceId, userId, {
      paidOn: '2026-03-10',
      linkedTransactionId: row.id,
    } as never);

    await settlesTo(row.id, {
      taxSource: TaxSource.PARSED,
      taxRateId: rates.reduced,
      taxAmount: 7.7,
      taxNetAmount: 110,
    });
  });

  it('keeps an invoice in another currency in that currency, for the return to convert at the day rate', async () => {
    const usd = (
      await dataSource
        .getRepository(Wallet)
        .save({ userId, workspaceId, name: 'Dollar account', currency: 'USD' })
    ).id;
    const invoice = await sentInvoice(
      [
        { unitPrice: 100, rate: 'twenty' },
        { unitPrice: 100, rate: 'reduced' },
      ],
      227,
      27,
      'USD',
    );

    const row = await receive(invoice, 227, undefined, usd);

    expect(row.currency).toBe('USD');
    expect(figures(row)).toMatchObject({ taxAmount: 27, taxNetAmount: 200, taxRateId: null });
    // 0.9 EUR a dollar on the day: 18.00 + 6.30.
    expect(await returnOf(0.9)).toMatchObject({ outputTax: 24.3, missingRates: [] });
  });

  it('gives the row back on "not this payment"', async () => {
    const invoice = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);
    const row = await bankRow(107);
    await link(invoice, row, 107);
    await settlesTo(row.id, { taxSource: TaxSource.PARSED, taxAmount: 7 });

    await occurrences.reject(invoice.id, workspaceId, userId, row.id);

    await settlesTo(row.id, engine(107));
  });

  it('splits a mixed 20 % / 7 % invoice paid in two parts by rate', async () => {
    const payable = await sentInvoice(
      [
        { unitPrice: 100, rate: 'twenty' },
        { unitPrice: 100, rate: 'reduced' },
      ],
      227,
      27,
    );

    const first = await receive(payable, 113.5);
    const second = await receive(payable, 113.5);

    for (const row of [first, second]) {
      expect(figures(row)).toEqual({
        taxRateId: null,
        taxSource: TaxSource.PARSED,
        taxAmount: 13.5,
        taxNetAmount: 100,
        taxReverseCharge: false,
        taxNotionalAmount: 13.5,
      });
      expect(await partsOf(row.id)).toEqual([
        { ratePercent: 20, tax: 10, net: 50, reverseCharge: false },
        { ratePercent: 7, tax: 3.5, net: 50, reverseCharge: false },
      ]);
    }
    const totals = await returnOf();
    expect(totals).toMatchObject({ outputTax: 27, inputTax: 0, netPayable: 27 });
    expect(totals.lines).toHaveLength(4);
  });

  it('takes the VAT of a mixed invoice from what the client paid, not the net of the fee', async () => {
    const payable = await sentInvoice(
      [
        { unitPrice: 100, rate: 'twenty' },
        { unitPrice: 100, rate: 'reduced' },
      ],
      227,
      27,
    );

    const row = await receive(payable, 227, 5);

    expect(Number(row.amount)).toBe(222);
    expect(figures(row)).toMatchObject({ taxAmount: 27, taxNetAmount: 200, taxRateId: null });
  });

  it('carries no VAT on a reverse-charge client\'s invoice paid by a matched bank row', async () => {
    const euClient = await dataSource.getRepository(Client).save({
      workspaceId,
      name: 'ACME Store GmbH',
      currency: 'EUR',
      email: 'billing@example.com',
      taxId: 'ATU00000000',
      countryCode: 'AT',
    });
    const payable = await sentInvoice([{ unitPrice: 1000, rate: 'reverse' }], 1000, 0);
    await dataSource
      .getRepository(Invoice)
      .update({ payableId: payable.id }, { clientId: euClient.id });
    const row = await bankRow(1000);
    expect((await txRepo.findOneByOrFail({ id: row.id })).taxSource).toBe(TaxSource.DEFAULT);

    await link(payable, row, 1000);

    await settlesTo(row.id, {
      taxSource: TaxSource.PARSED,
      taxRateId: rates.reverse,
      taxAmount: 0,
      taxReverseCharge: true,
    });
  });

  it('carries no VAT on lines the invoice charged none on, not the default rate', async () => {
    const payable = await sentInvoice([{ unitPrice: 100, rate: null }], 100, 0);

    expect(figures(await receive(payable, 100))).toEqual({
      taxRateId: null,
      taxSource: TaxSource.PARSED,
      taxAmount: 0,
      taxNetAmount: 100,
      taxReverseCharge: false,
      taxNotionalAmount: 0,
    });
    expect(await returnOf()).toMatchObject({ outputTax: 0, lines: [] });
  });

  it('keeps a reverse-charged sale at no notional VAT on a non-zero reverse-charge rate', async () => {
    // The twin jurisdiction adoption creates: 19 %, reverse charged.
    const twin = (
      await dataSource
        .getRepository(TaxRate)
        .save({ workspaceId, name: 'Standard 19% reverse charge', rate: 19, isReverseCharge: true })
    ).id;
    const payable = await sentInvoice([{ unitPrice: 1000, rate: null }], 1000, 0);
    await dataSource.getRepository(InvoiceLineItem).update({ taxRateId: IsNull() }, { taxRateId: twin });

    const row = await receive(payable, 1000);

    expect(figures(row)).toEqual({
      taxRateId: twin,
      taxSource: TaxSource.PARSED,
      taxAmount: 0,
      taxNetAmount: 1000,
      taxReverseCharge: true,
      taxNotionalAmount: 0,
    });
    expect(await returnOf()).toMatchObject({ outputTax: 0, inputTax: 0 });
  });

  it("makes each payment's parts add up to the payment, cent rounding included", async () => {
    // Two groups of 107.00; a payment of 107.01 rounds each half up to 53.51.
    const payable = await sentInvoice(
      [
        { unitPrice: 100, rate: 'reduced' },
        { unitPrice: 107, rate: null },
      ],
      214,
      7,
    );

    const row = await receive(payable, 107.01);

    expect(figures(row)).toMatchObject({ taxAmount: 3.5, taxNetAmount: 103.51 });
  });

  it('converts at no more than the day rate a row in another currency that carries other money too', async () => {
    const invoice = await sentInvoice([{ unitPrice: 100, rate: 'standard' }], 119, 19);
    // 300 dollars came in; 119 euros of it were the invoice, at 1.10 dollars a euro.
    dayRate = 1.1;
    const row = await bankRow(300, 'USD');

    await payables.markAsPaid(invoice.id, workspaceId, userId, {
      paidOn: '2026-03-10',
      linkedTransactionId: row.id,
    } as never);

    await settlesTo(row.id, { taxSource: TaxSource.PARSED, taxAmount: 20.9, taxNetAmount: 110 });
  });

  it('leaves the row unassessed while the day has no rate, and fills it once one is entered', async () => {
    const invoice = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);
    const row = await bankRow(117.7, 'USD');
    await txRepo.update({ id: row.id }, { isVerified: true });
    dayRate = null;
    try {
      await payables.markAsPaid(invoice.id, workspaceId, userId, {
        paidOn: '2026-03-10',
        linkedTransactionId: row.id,
      } as never);

      // Not the category's 19 %: nothing, until the invoice's own VAT can be stated.
      await settlesTo(row.id, { taxSource: TaxSource.PARSED, taxRateId: null });
      expect(await txRepo.findOneByOrFail({ id: row.id })).toMatchObject({
        taxAmount: null,
        taxNetAmount: null,
      });
      const totals = await returnOf();
      expect(totals.missingRates).toMatchObject([{ transactionId: row.id, currency: 'EUR' }]);
      expect(totals.invoiceVatPending).toBe(1);
    } finally {
      dayRate = 1.12;
    }

    await new InvoiceRateListener(dataSource).rerun({ workspaceId });

    await settlesTo(row.id, { taxSource: TaxSource.PARSED, taxAmount: 7.7, taxNetAmount: 110 });
  });

  /** The tax reserve's earnings, as its page reads March. */
  async function otherFigures() {
    const rates = { getRateOrNull: async () => 1, workspaceCurrency: async () => 'EUR' } as never;
    const reserve = new TaxReserveService(
      txRepo,
      dataSource.getRepository(Workspace),
      dataSource.getRepository(Category),
      {} as never,
      {
        getReserveSettings: async () => ({ percent: 10, paymentsCategoryId: null }),
        reserveSetUpOn: async () => null,
      } as never,
      rates,
    );
    return { reserve: await reserve.getReserve(workspaceId, new Date('2026-03-31T12:00:00Z')) };
  }

  it('puts a waiting row on the return once the rate arrives without anyone entering it', async () => {
    const invoice = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);
    const row = await bankRow(117.7, 'USD');
    await txRepo.update({ id: row.id }, { isVerified: true });
    dayRate = null;
    await payables.markAsPaid(invoice.id, workspaceId, userId, {
      paidOn: '2026-03-10',
      linkedTransactionId: row.id,
    } as never);
    await settlesTo(row.id, { taxSource: TaxSource.PARSED, taxAmount: 0 });

    rateFails = true;
    try {
      expect((await returnOf()).missingRates).toMatchObject([{ transactionId: row.id }]);
      const short = await otherFigures();
      expect(short.reserve.incomeTax).toMatchObject({ earnings: null, amount: null });
    } finally {
      rateFails = false;
      // The feed has it now: no event fires.
      dayRate = 1.12;
    }
    // The return states what the rate gives at once, and writes nothing.
    const read = await returnOf();
    expect(read.missingRates).toEqual([]);
    expect(read.lines).toMatchObject([{ transactionId: row.id, taxAmount: 7.7 }]);
    expect(read.invoiceVatPending).toBe(0);
    expect(await txRepo.findOneByOrFail({ id: row.id })).toMatchObject({ taxAmount: null });

    // So does the reserve, and still nothing is written.
    const before = await txRepo.findOneByOrFail({ id: row.id });
    const shown = await otherFigures();
    expect(shown.reserve.missing).toEqual([]);
    expect(shown.reserve.incomeTax?.earnings).toBeGreaterThanOrEqual(110);
    expect(await txRepo.findOneByOrFail({ id: row.id })).toEqual(before);

    await new InvoiceRateListener(dataSource).sweep();
    const totals = await returnOf();

    expect(totals.missingRates).toEqual([]);
    expect(totals.lines).toMatchObject([{ transactionId: row.id, taxAmount: 7.7 }]);
  });

  it("takes money refunded to a customer off the reserve's earnings, and nothing else paid out (#1909)", async () => {
    const sale = await bankRow(238);
    const out = (categoryId: string | null, amount: number) =>
      txRepo.save(
        txRepo.create({
          workspaceId,
          statementId,
          transactionDate: new Date('2026-03-20T00:00:00'),
          counterpartyName: 'CLIENT ONE GMBH',
          paymentPurpose: 'Refund INV-1',
          currency: 'EUR',
          transactionType: TransactionType.EXPENSE,
          categoryId,
          amount,
          debit: amount,
          credit: null,
        }),
      );
    const refund = await out(salesId, 119);
    const unfiled = await out(null, 50);
    await taxAssignment.reassess(workspaceId, { ids: [refund.id] });
    await txRepo.update({ id: In([sale.id, refund.id, unfiled.id]) }, { isVerified: true });

    // 200 net earned, 100 net of it paid back; a payment out with no category is no refund.
    const { reserve } = await otherFigures();
    expect(reserve.incomeTax).toMatchObject({ earnings: 100, amount: 10 });
  });

  it('holds no share below zero when a refund outweighs the sales of the year (#1909)', async () => {
    const refund = await txRepo.save(
      txRepo.create({
        workspaceId,
        statementId,
        transactionDate: new Date('2026-01-12T00:00:00'),
        counterpartyName: 'CLIENT ONE GMBH',
        paymentPurpose: 'Refund INV-0',
        currency: 'EUR',
        transactionType: TransactionType.EXPENSE,
        categoryId: salesId,
        amount: 119,
        debit: 119,
        credit: null,
      }),
    );
    await taxAssignment.reassess(workspaceId, { ids: [refund.id] });
    await txRepo.update({ id: refund.id }, { isVerified: true });

    const { reserve } = await otherFigures();
    expect(reserve.incomeTax).toMatchObject({ earnings: 0, amount: 0 });
  });

  /** The returns service as it files: real rows and returns, the March period. */
  async function filingService() {
    const [{ id }] = await dataSource.query('SELECT id FROM tax_jurisdictions LIMIT 1');
    return new TaxReturnsService(
      dataSource.getRepository(TaxReturn),
      txRepo,
      { getCurrentJurisdiction: async () => ({ id, currency: 'EUR' }) } as never,
      { getRateOrNull: async () => 1 } as never,
      {} as never,
      { createEvent: vi.fn() } as never,
      { emit: vi.fn() } as never,
    );
  }

  it('files the figures of a row whose rate has arrived, and stores them on the row', async () => {
    const invoice = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);
    const row = await bankRow(117.7, 'USD');
    await txRepo.update({ id: row.id }, { isVerified: true });
    dayRate = null;
    await link(invoice, row, 107);
    await settlesTo(row.id, { taxSource: TaxSource.PARSED, taxAmount: 0 });
    dayRate = 1.12;
    const service = await filingService();

    const filed = await service.file(workspaceId, '2026-03-01', '2026-03-31');

    expect(Number(filed.outputTax)).toBe(7.7);
    expect(await txRepo.findOneByOrFail({ id: row.id })).toMatchObject({ taxLocked: true });
    expect(await stored(row.id)).toMatchObject({ taxAmount: 7.7, taxNetAmount: 110 });
    await dataSource.getRepository(TaxReturn).delete({ workspaceId });
  });

  it('refuses to file a row whose figures could not be stored, though a read has them', async () => {
    const invoice = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);
    const row = await bankRow(117.7, 'USD');
    await txRepo.update({ id: row.id }, { isVerified: true });
    dayRate = null;
    await link(invoice, row, 107);
    await settlesTo(row.id, { taxSource: TaxSource.PARSED, taxAmount: 0 });
    dayRate = 1.12;
    const service = await filingService();
    // The write of the figures fails; only the read can work them out.
    const failing = vi
      .spyOn(dataSource.manager, 'query')
      .mockImplementationOnce(async () => [] as never);

    await expect(service.file(workspaceId, '2026-03-01', '2026-03-31')).rejects.toMatchObject({
      response: { missingRates: [expect.objectContaining({ transactionId: row.id })] },
    });

    failing.mockRestore();
    expect(await txRepo.findOneByOrFail({ id: row.id })).toMatchObject({
      taxAmount: null,
      taxLocked: false,
    });
  });

  it('leaves a past version as it was copied: the schedule does not fill its rows', async () => {
    const invoice = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);
    const row = await bankRow(117.7, 'USD');
    await txRepo.update({ id: row.id }, { isVerified: true });
    dayRate = null;
    await link(invoice, row, 107);
    await settlesTo(row.id, { taxSource: TaxSource.PARSED, taxAmount: 0 });
    dayRate = 1.12;
    await dataSource.query(`UPDATE workspaces SET kind = 'version' WHERE id = $1`, [workspaceId]);
    try {
      await new InvoiceRateListener(dataSource).sweep();
      expect(await txRepo.findOneByOrFail({ id: row.id })).toMatchObject({ taxAmount: null });
      // Nor does reading its return work them out.
      expect((await returnOf()).missingRates).toMatchObject([{ transactionId: row.id }]);
      // It still says from which day the rate was missing: the contract asks for it.
      expect(await daylessGaps(returnOf)).toEqual([]);
    } finally {
      await dataSource.query(`UPDATE workspaces SET kind = 'standard' WHERE id = $1`, [workspaceId]);
    }
  });

  it('redoes an unfiled converted row when the entered rate changes, never a filed one', async () => {
    const invoice = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);
    const second = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);
    // A mistyped first rate, under the bank's 1.10, so the day rate binds.
    dayRate = 1.01;
    const open = await bankRow(117.7, 'USD');
    const filed = await bankRow(117.7, 'USD');
    try {
      await link(invoice, open, 107);
      await link(second, filed, 107);
      await settlesTo(open.id, { taxSource: TaxSource.PARSED, taxAmount: 7.07 });
      await settlesTo(filed.id, { taxSource: TaxSource.PARSED, taxAmount: 7.07 });
      await txRepo.update({ id: filed.id }, { taxLocked: true });

      dayRate = 1.05;
      await new InvoiceRateListener(dataSource).rerun({ workspaceId });

      await settlesTo(open.id, { taxSource: TaxSource.PARSED, taxAmount: 7.35 });
      expect(await stored(filed.id)).toMatchObject({ taxAmount: 7.07 });
    } finally {
      dayRate = 1.12;
    }
  });

  /** A paid row left waiting for a rate, which the feed has since delivered. */
  async function waitingRowWithArrivedRate() {
    const invoice = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);
    const row = await bankRow(117.7, 'USD');
    await txRepo.update({ id: row.id }, { isVerified: true });
    dayRate = null;
    await link(invoice, row, 107);
    await settlesTo(row.id, { taxSource: TaxSource.PARSED, taxAmount: 0 });
    dayRate = 1.12;
    return txRepo.findOneByOrFail({ id: row.id });
  }

  /** What the response interceptor would refuse: currencies named without a day. */
  const daylessGaps = (read: () => Promise<{ missingRates: unknown[] }>) =>
    withGapLog(async () => gapsWithoutDays(fillMissing(await read())));

  it('lists a late row whose rate has arrived with its tax, not as missing a rate', async () => {
    const row = await waitingRowWithArrivedRate();

    const listed = await notInFiledReturn(
      txRepo,
      { getRateOrNull: async () => 1, workspaceCurrency: async () => 'EUR' } as never,
      {
        workspaceId,
        periodStart: '2026-03-01',
        periodEnd: '2026-03-31',
        filedAt: new Date(),
        snapshot: [],
        currency: 'EUR',
      },
    );

    expect(listed).toMatchObject([
      { transactionId: row.id, reason: 'changed_late', taxAmount: 7.7, currency: 'USD' },
    ]);
    expect(await txRepo.findOneByOrFail({ id: row.id })).toEqual(row);
  });

  it('lists a payment waiting for a rate on the filed return of its period', async () => {
    const invoice = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);
    const row = await bankRow(117.7, 'USD');
    await txRepo.update({ id: row.id }, { isVerified: true });
    dayRate = null;
    try {
      await link(invoice, row, 107);
      await settlesTo(row.id, { taxSource: TaxSource.PARSED });

      const listed = await notInFiledReturn(
        txRepo,
        { getRateOrNull: async () => 1, workspaceCurrency: async () => 'EUR' } as never,
        {
          workspaceId,
          periodStart: '2026-03-01',
          periodEnd: '2026-03-31',
          filedAt: new Date(),
          snapshot: [],
          currency: 'EUR',
        },
      );

      expect(listed).toMatchObject([
        { transactionId: row.id, reason: 'no_rate', taxAmount: null, currency: 'EUR', to: 'USD' },
      ]);
    } finally {
      dayRate = 1.12;
    }
  });

  it('keeps a filed mixed row at its stored figures when its payments change after filing', async () => {
    const first = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);
    const second = await sentInvoice([{ unitPrice: 100, rate: 'standard' }], 119, 19);
    const row = await bankRow(226);
    await txRepo.update({ id: row.id }, { isVerified: true });
    await payables.allocateTransaction(workspaceId, userId, {
      transactionId: row.id,
      paidOn: '2026-03-10',
      allocations: [
        { payableId: first.id, amount: 107 },
        { payableId: second.id, amount: 119 },
      ],
    } as never);
    await settlesTo(row.id, { taxSource: TaxSource.PARSED, taxRateId: null, taxAmount: 26 });
    await txRepo.update({ id: row.id }, { taxLocked: true });

    for (const payable of [second, first]) {
      const [payment] = await payables.listPayments(payable.id, workspaceId);
      await payables.removePayment(payable.id, payment.id, workspaceId);
      await settlesTo(row.id, { taxSource: TaxSource.PARSED, taxRateId: null, taxAmount: 26 });

      expect(await returnOf()).toMatchObject({ outputTax: 26 });
    }
  });

  it('names a split row with no exchange rate once', async () => {
    const usd = (
      await dataSource
        .getRepository(Wallet)
        .save({ userId, workspaceId, name: 'Dollar account', currency: 'USD' })
    ).id;
    const invoice = await sentInvoice(
      [
        { unitPrice: 100, rate: 'twenty' },
        { unitPrice: 100, rate: 'reduced' },
      ],
      227,
      27,
      'USD',
    );
    const row = await receive(invoice, 227, undefined, usd);

    const totals = await returnOf(null);

    expect(totals.missingRates).toEqual([expect.objectContaining({ transactionId: row.id })]);
  });

  it('links a row in another currency on a pool with one connection left', async () => {
    const invoice = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);
    const row = await bankRow(117.7, 'USD');
    await new Promise(resolve => setTimeout(resolve, 300));

    const poolSize =
      (dataSource.driver as unknown as { master: { options: { max?: number } } }).master.options
        .max ?? 10;
    const held: QueryRunner[] = [];
    try {
      for (let index = 0; index < poolSize - 1; index += 1) {
        const runner = dataSource.createQueryRunner();
        await runner.connect();
        held.push(runner);
      }
      // The payment's transaction takes the last connection: the day's rate
      // must not ask the pool for another while it holds it.
      const linked = payables
        .markAsPaid(invoice.id, workspaceId, userId, {
          paidOn: '2026-03-10',
          linkedTransactionId: row.id,
        } as never)
        .then(() => 'linked');
      const outcome = await Promise.race([
        linked,
        new Promise(resolve => setTimeout(() => resolve('stuck'), 5_000)),
      ]);
      expect(outcome).toBe('linked');
    } finally {
      await Promise.all(held.map(runner => runner.release()));
    }

    await settlesTo(row.id, { taxSource: TaxSource.PARSED, taxAmount: 7.7, taxNetAmount: 110 });
  });

  it('never writes over a rate picked by hand while the day rate is looked up', async () => {
    const invoice = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);
    const row = await bankRow(117.7, 'USD');
    let open = () => undefined as void;
    rateGate = new Promise(resolve => {
      open = resolve;
    });
    const exchangeRates = rateService;
    const asked = exchangeRates.getRateOrNull.mock.calls.length;

    await payables.markAsPaid(invoice.id, workspaceId, userId, {
      paidOn: '2026-03-10',
      linkedTransactionId: row.id,
    } as never);
    // The pass after the commit waits for the rate; meanwhile the user picks one.
    await vi.waitFor(() => expect(exchangeRates.getRateOrNull.mock.calls.length).toBeGreaterThan(asked));
    const byHand = { taxRateId: rates.standard, taxSource: TaxSource.MANUAL, taxAmount: 18.79 };
    await txRepo.update({ id: row.id }, byHand);
    open();
    await new Promise(resolve => setTimeout(resolve, 500));

    expect(await stored(row.id)).toMatchObject(byHand);
  });

  describe('a reassessment that read the row before the user changed its rate', () => {
    const byHand = (rate: 'reduced' | 'twenty') => ({
      taxRateId: rates[rate],
      taxSource: TaxSource.MANUAL,
    });

    /** Reassesses the row while `change` lands between its read and its write. */
    async function reassessDuring(row: Transaction, change: object): Promise<number> {
      const resolve = taxAssignment.resolve.bind(taxAssignment);
      const spy = vi.spyOn(taxAssignment, 'resolve').mockImplementation(async (...args) => {
        const figures = await resolve(...args);
        await txRepo.update({ id: row.id }, change);
        return figures;
      });
      try {
        return await taxAssignment.reassess(workspaceId, { ids: [row.id] });
      } finally {
        spy.mockRestore();
      }
    }

    /** A bank row with no assessment of its own still running. */
    async function quietRow(): Promise<Transaction> {
      const row = await bankRow(107);
      await taxSubscriber.settled();
      return row;
    }

    it('keeps the rate picked by hand meanwhile', async () => {
      const row = await quietRow();
      await txRepo.update({ id: row.id }, { taxRateId: null, taxSource: null, taxAmount: null });

      expect(await reassessDuring(row, byHand('reduced'))).toBe(0);
      expect(await stored(row.id)).toMatchObject(byHand('reduced'));
    });

    it('keeps the second of two rates picked by hand', async () => {
      const row = await quietRow();
      await txRepo.update({ id: row.id }, byHand('reduced'));

      expect(await reassessDuring(row, byHand('twenty'))).toBe(0);
      expect(await stored(row.id)).toMatchObject(byHand('twenty'));
    });

    it('does not bring back a rate the user just took off', async () => {
      const row = await quietRow();
      await txRepo.update({ id: row.id }, byHand('reduced'));

      expect(await reassessDuring(row, { taxRateId: null, taxSource: null })).toBe(0);
      expect(await stored(row.id)).toMatchObject({ taxRateId: null, taxSource: null });
    });

    it('keeps the figures of an invoice at the same rate the row came to pay meanwhile', async () => {
      const row = await quietRow();
      await txRepo.update({ id: row.id }, byHand('reduced'));
      const invoiced = { taxRateId: rates.reduced, taxSource: TaxSource.PARSED, taxAmount: 3.5 };

      expect(await reassessDuring(row, invoiced)).toBe(0);
      expect(await stored(row.id)).toMatchObject(invoiced);
    });

    it('still works out the figures of a rate picked by hand that nobody changes', async () => {
      const row = await quietRow();
      await txRepo.update({ id: row.id }, byHand('reduced'));

      expect(await taxAssignment.reassess(workspaceId, { ids: [row.id] })).toBe(1);
      expect(await stored(row.id)).toMatchObject({ ...byHand('reduced'), taxAmount: 7 });
    });

    it('hands a row whose rate picked by hand was deleted back to the engine', async () => {
      const row = await quietRow();
      // What deleting the rate leaves: its foreign key clears the id alone.
      await txRepo.update({ id: row.id }, { taxRateId: null, taxSource: TaxSource.MANUAL, taxAmount: 7 });

      expect(await taxAssignment.reassess(workspaceId, { ids: [row.id] })).toBe(1);
      expect(await stored(row.id)).toMatchObject(engine(107));
    });
  });

  it('names on the return a payment in another currency still waiting for its VAT', async () => {
    const invoice = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);
    // No rate stored for the day: the invoice's VAT cannot be worked out yet.
    dayRate = null;
    const row = await bankRow(117.7, 'USD');
    await txRepo.update({ id: row.id }, { isVerified: true });
    const plain = await bankRow(107);
    await txRepo.update({ id: plain.id }, { isVerified: true });
    const other = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);

    await payables.markAsPaid(invoice.id, workspaceId, userId, {
      paidOn: '2026-03-10',
      linkedTransactionId: row.id,
    } as never);
    await link(other, plain, 107);
    await settlesTo(plain.id, { taxSource: TaxSource.PARSED, taxAmount: 7 });
    await new Promise(resolve => setTimeout(resolve, 300));
    await settlesTo(row.id, { taxSource: TaxSource.PARSED, taxAmount: 0 });

    expect((await returnOf(1)).invoiceVatPending).toBe(1);
  });

  it('names on the return a row whose second invoice could not be priced after commit', async () => {
    const first = await sentInvoice([{ unitPrice: 100, rate: 'reduced' }], 107, 7);
    const second = await sentInvoice([{ unitPrice: 100, rate: 'standard' }], 119, 19);
    const row = await bankRow(250, 'USD');
    await txRepo.update({ id: row.id }, { isVerified: true });
    await payables.markAsPaid(first.id, workspaceId, userId, {
      paidOn: '2026-03-10',
      linkedTransactionId: row.id,
    } as never);
    await settlesTo(row.id, { taxSource: TaxSource.PARSED });

    // The second invoice lands while the rates cannot be read: the pass after commit fails.
    rateFails = true;
    await payables.markAsPaid(second.id, workspaceId, userId, {
      paidOn: '2026-03-10',
      linkedTransactionId: row.id,
    } as never);
    await new Promise(resolve => setTimeout(resolve, 500));

    expect((await stored(row.id)).taxSource).not.toBe(TaxSource.PARSED);
    expect((await returnOf(1)).invoiceVatPending).toBe(1);
  });
});
