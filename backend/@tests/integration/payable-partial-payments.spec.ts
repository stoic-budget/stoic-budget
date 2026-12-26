/**
 * Integration test — partial payments, against a real Postgres.
 *
 * The money people actually send: part of a bill, instalments, one wire
 * covering several invoices, a processor fee kept on the way. The status is
 * derived from the payment log, so only a database shows whether the two agree.
 */
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { HttpException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Client as PgClient } from 'pg';
import { DataSource, type Repository } from 'typeorm';

import * as entityIndex from '../../src/entities';
import {
  BankName,
  Category,
  CategoryType,
  FileType,
  Payable,
  PayableDirection,
  PayablePayment,
  PayableStatus,
  Statement,
  StatementStatus,
  Transaction,
  TransactionType,
  User,
  Wallet,
  Workspace,
} from '../../src/entities';
import { ExchangeRatesService } from '../../src/modules/exchange-rates/exchange-rates.service';
import { NotificationsService } from '../../src/modules/notifications/notifications.service';
import { PayableRecurrenceService } from '../../src/modules/payables/payable-recurrence.service';
import { PayablesService } from '../../src/modules/payables/payables.service';
import { PayablesExportService } from '../../src/modules/payables/payables-export.service';
import { WorkspaceCurrencyService } from '../../src/modules/workspaces/workspace-currency.service';
import { UnbookedPaymentsService } from '../../src/modules/payables/unbooked-payments.service';

const BASE_URL = process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_partial_payments_${process.pid}`;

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

const daysAgo = (days: number): string => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
};

describe('partial payments (real Postgres)', () => {
  vi.setConfig({ testTimeout: 180_000 });

  let dataSource: DataSource;
  let payables: PayablesService;
  let payableRepo: Repository<Payable>;
  let paymentRepo: Repository<PayablePayment>;
  let txRepo: Repository<Transaction>;
  let workspaceId: string;
  let userId: string;
  let walletId: string;
  let categoryId: string;
  let statementId: string;

  const bill = (fields: Partial<Payable> = {}) =>
    payableRepo.save(
      payableRepo.create({
        workspaceId,
        createdById: userId,
        vendor: 'Acme',
        amount: 1000,
        currency: 'EUR',
        dueDate: new Date(daysAgo(2)),
        status: PayableStatus.TO_PAY,
        ...fields,
      }),
    );

  const transaction = (fields: Partial<Transaction>) =>
    txRepo.save(
      txRepo.create({
        workspaceId,
        statementId,
        transactionDate: new Date(daysAgo(1)),
        counterpartyName: 'Acme',
        paymentPurpose: 'Payment',
        currency: 'EUR',
        transactionType: TransactionType.EXPENSE,
        amount: 400,
        debit: 400,
        // Only a confirmed bank row may settle a bill.
        isVerified: true,
        ...fields,
      }),
    );

  async function errorOf(promise: Promise<unknown>) {
    try {
      await promise;
    } catch (error) {
      const http = error as HttpException;
      return { status: http.getStatus(), code: (http.getResponse() as { code?: string }).code };
    }
    return null;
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
        PayablesService,
        // As in the app: an edit of a bill of a series is saved through it.
        PayableRecurrenceService,
        WorkspaceCurrencyService,
        { provide: ExchangeRatesService, useValue: { getRateQuote: vi.fn(), getRate: vi.fn() } },
        { provide: NotificationsService, useValue: { createForWorkspaceMembers: vi.fn() } },
        { provide: PayablesExportService, useValue: {} },
        ...ENTITIES.map(entity => ({
          provide: getRepositoryToken(entity),
          useValue: dataSource.getRepository(entity),
        })),
      ],
    }).compile();
    payables = moduleRef.get(PayablesService);
    payableRepo = dataSource.getRepository(Payable);
    paymentRepo = dataSource.getRepository(PayablePayment);
    txRepo = dataSource.getRepository(Transaction);

    workspaceId = (
      await dataSource.getRepository(Workspace).save({ name: 'Partials WS', currency: 'EUR' })
    ).id;
    userId = (
      await dataSource.getRepository(User).save(
        dataSource.getRepository(User).create({
          email: `partials-${randomUUID()}@example.com`,
          passwordHash: 'x',
          name: 'Partials Tester',
          workspaceId,
        }),
      )
    ).id;
    const wallets = dataSource.getRepository(Wallet);
    walletId = (
      await wallets.save(wallets.create({ userId, workspaceId, name: 'Till', currency: 'EUR' }))
    ).id;
    categoryId = (
      await dataSource
        .getRepository(Category)
        .save({ workspaceId, userId, name: 'Services', type: CategoryType.EXPENSE })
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
  });

  afterAll(async () => {
    await dataSource?.destroy();
    const admin = new PgClient({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  });

  afterEach(async () => {
    await dataSource.query('DELETE FROM "payable_payments"');
    await dataSource.query('DELETE FROM "payables"');
    // Every transaction of the workspace, not just the statement's: a cash
    // payment is recorded with no statement and would survive into the next test.
    await dataSource.query('DELETE FROM "transactions" WHERE "workspace_id" = $1', [workspaceId]);
  });

  it('reads as partially paid, with what is still outstanding', async () => {
    const payable = await bill();

    const afterFirst = await payables.addPayment(payable.id, workspaceId, userId, {
      amount: 400,
      paidOn: daysAgo(1),
    });

    expect(afterFirst.status).toBe(PayableStatus.PARTIALLY_PAID);
    expect(Number(afterFirst.paidAmount)).toBe(400);
    expect(afterFirst.paidAt).toBeNull();
  });

  it('closes the bill when the instalments add up', async () => {
    const payable = await bill();
    await payables.addPayment(payable.id, workspaceId, userId, { amount: 400 });
    await payables.addPayment(payable.id, workspaceId, userId, { amount: 350 });

    const settled = await payables.addPayment(payable.id, workspaceId, userId, { amount: 250 });

    expect(settled.status).toBe(PayableStatus.PAID);
    expect(Number(settled.paidAmount)).toBe(1000);
    expect(settled.paidAt).toBeInstanceOf(Date);
    expect(await payables.listPayments(payable.id, workspaceId)).toHaveLength(3);
  });

  it('refuses more than is outstanding, and anything that is not money', async () => {
    const payable = await bill();
    await payables.addPayment(payable.id, workspaceId, userId, { amount: 900 });

    expect(
      await errorOf(payables.addPayment(payable.id, workspaceId, userId, { amount: 200 })),
    ).toEqual({ status: 400, code: 'PAYABLE_PAYMENT_EXCEEDS_OUTSTANDING' });
    expect(
      await errorOf(payables.addPayment(payable.id, workspaceId, userId, { amount: 0 })),
    ).toEqual({ status: 400, code: 'PAYABLE_PAYMENT_NOT_POSITIVE' });
    expect(Number((await payables.findOne(payable.id, workspaceId)).paidAmount)).toBe(900);
  });

  it('keeps the processor fee apart from what the client owes', async () => {
    const payable = await bill({ amount: 1000, direction: PayableDirection.RECEIVABLE });
    // The client sent 1000; the processor kept 29, so the bank shows 971.
    const received = await transaction({
      amount: 971,
      debit: null,
      credit: 971,
      transactionType: TransactionType.INCOME,
    });

    const settled = await payables.addPayment(payable.id, workspaceId, userId, {
      amount: 1000,
      feeAmount: 29,
      linkedTransactionId: received.id,
    });

    expect(settled.status).toBe(PayableStatus.PAID);
    const [payment] = await payables.listPayments(payable.id, workspaceId);
    expect(Number(payment.amount)).toBe(1000);
    expect(Number(payment.feeAmount)).toBe(29);
    expect(payment.transactionId).toBe(received.id);
  });

  it('spreads one transaction over several bills', async () => {
    const first = await bill({ amount: 500, vendor: 'Beta' });
    const second = await bill({ amount: 300, vendor: 'Beta' });
    const third = await bill({ amount: 200, vendor: 'Beta' });
    const wire = await transaction({ amount: 1000, debit: 1000 });

    const settled = await payables.allocateTransaction(workspaceId, userId, {
      transactionId: wire.id,
      paidOn: daysAgo(1),
      allocations: [
        { payableId: first.id, amount: 500 },
        { payableId: second.id, amount: 300 },
        { payableId: third.id, amount: 200 },
      ],
    });

    expect(settled.map(row => row.status)).toEqual([
      PayableStatus.PAID,
      PayableStatus.PAID,
      PayableStatus.PAID,
    ]);
    expect(await paymentRepo.count({ where: { transactionId: wire.id } })).toBe(3);
  });

  it('applies the same transaction to one bill only once', async () => {
    const payable = await bill({ amount: 1000 });
    const wire = await transaction({ amount: 400, debit: 400 });

    await payables.addPayment(payable.id, workspaceId, userId, {
      amount: 400,
      linkedTransactionId: wire.id,
    });
    // A retried request must not credit the bill twice.
    const again = await payables.addPayment(payable.id, workspaceId, userId, {
      amount: 400,
      linkedTransactionId: wire.id,
    });

    expect(Number(again.paidAmount)).toBe(400);
    expect(await paymentRepo.count({ where: { payableId: payable.id } })).toBe(1);
  });

  it('takes a payment back and the bill reopens', async () => {
    const payable = await bill({ amount: 1000 });
    await payables.addPayment(payable.id, workspaceId, userId, { amount: 600 });
    const settled = await payables.addPayment(payable.id, workspaceId, userId, { amount: 400 });
    expect(settled.status).toBe(PayableStatus.PAID);

    const [newest] = await payables.listPayments(payable.id, workspaceId);
    const reopened = await payables.removePayment(payable.id, newest.id, workspaceId);

    expect(reopened.status).toBe(PayableStatus.PARTIALLY_PAID);
    expect(Number(reopened.paidAmount)).toBe(600);
    expect(reopened.paidAt).toBeNull();
  });

  it('goes back to overdue, not to-pay, when the last payment is removed', async () => {
    const payable = await bill({ amount: 100, dueDate: new Date(daysAgo(10)) });
    await payables.addPayment(payable.id, workspaceId, userId, { amount: 100 });
    const [only] = await payables.listPayments(payable.id, workspaceId);

    const reopened = await payables.removePayment(payable.id, only.id, workspaceId);

    expect(reopened.status).toBe(PayableStatus.OVERDUE);
    expect(Number(reopened.paidAmount)).toBe(0);
  });

  it('files a late bill under Overdue before the morning sweep marks it, not under its stored status (#1753)', async () => {
    const late = await bill({ dueDate: new Date(daysAgo(1)) });
    const partlyLate = await bill({
      dueDate: new Date(daysAgo(1)),
      status: PayableStatus.PARTIALLY_PAID,
      paidAmount: 100,
    });
    const dueToday = await bill({ dueDate: new Date(daysAgo(0)) });
    const undated = await bill({ dueDate: null as unknown as Date });
    const listed = async (status: PayableStatus) =>
      (await payables.findAll(workspaceId, { status, page: 1, limit: 20 } as never)).data
        .map(row => row.id)
        .sort();

    expect(await listed(PayableStatus.OVERDUE)).toEqual([late.id, partlyLate.id].sort());
    expect(await listed(PayableStatus.TO_PAY)).toEqual([dueToday.id, undated.id].sort());
    expect(await listed(PayableStatus.PARTIALLY_PAID)).toEqual([]);
  });

  describe('a bill the sweep marked overdue, its due date edited (#1753)', () => {
    const storedStatus = async (id: string) =>
      (await payableRepo.findOneByOrFail({ id })).status;
    // As the morning sweep leaves it.
    const markedOverdue = async (fields: Partial<Payable> = {}) => {
      const payable = await bill({ dueDate: new Date(daysAgo(1)), ...fields });
      expect((await payables.markOverduePayables()).map(row => row.id)).toContain(payable.id);
      return payable;
    };
    // Only the date, as a custom table's Due date cell or an API client sends it.
    const moveDue = (id: string, dueDate: string | null) =>
      payables.update(id, workspaceId, userId, { dueDate } as never);

    it('reopens it as to pay when only the due date is sent, moved later', async () => {
      const payable = await markedOverdue();

      expect((await moveDue(payable.id, daysAgo(-14))).status).toBe(PayableStatus.TO_PAY);
      expect(await storedStatus(payable.id)).toBe(PayableStatus.TO_PAY);
    });

    it('reopens it when the due date is cleared', async () => {
      const payable = await markedOverdue();

      await moveDue(payable.id, null);

      expect(await storedStatus(payable.id)).toBe(PayableStatus.TO_PAY);
    });

    it('reopens a part-paid one as part paid', async () => {
      const payable = await markedOverdue({ status: PayableStatus.TO_PAY, paidAmount: 40 });

      await moveDue(payable.id, daysAgo(-14));

      expect(await storedStatus(payable.id)).toBe(PayableStatus.PARTIALLY_PAID);
    });

    it('reopens a bill of a series, saved through the series', async () => {
      const payable = await markedOverdue();
      await payableRepo.update(
        { id: payable.id },
        { seriesId: payable.id, occurrenceDate: daysAgo(1) as unknown as Date },
      );

      await moveDue(payable.id, daysAgo(-14));

      expect(await storedStatus(payable.id)).toBe(PayableStatus.TO_PAY);
    });

    it('reopens it when the edit form sends the old status back with the new date', async () => {
      const payable = await markedOverdue();

      await payables.update(payable.id, workspaceId, userId, {
        status: PayableStatus.OVERDUE,
        dueDate: daysAgo(-14),
      } as never);

      expect(await storedStatus(payable.id)).toBe(PayableStatus.TO_PAY);
    });

    it('is marked again, and its notice goes out, once the new date has passed too', async () => {
      const payable = await markedOverdue();
      await moveDue(payable.id, daysAgo(-14));
      // Two weeks on: the new date is behind us.
      await payableRepo.update({ id: payable.id }, { dueDate: daysAgo(1) as unknown as Date });

      // The sweep answers what it marked, each with its `payable.overdue` event.
      expect((await payables.markOverduePayables()).map(row => row.id)).toContain(payable.id);
      expect(await storedStatus(payable.id)).toBe(PayableStatus.OVERDUE);
    });

    it('never marks a bill overdue itself: moved into the past, it waits for the sweep', async () => {
      const payable = await bill({ dueDate: new Date(daysAgo(-14)) });

      await moveDue(payable.id, daysAgo(3));

      expect(await storedStatus(payable.id)).toBe(PayableStatus.TO_PAY);
    });
  });

  it('files every bill under exactly one status, and the cards count the same bills (#1753)', async () => {
    const bills = {
      partlyLate: await bill({
        dueDate: new Date(daysAgo(1)),
        status: PayableStatus.PARTIALLY_PAID,
        paidAmount: 40,
      }),
      late: await bill({ dueDate: new Date(daysAgo(1)) }),
      // Stored overdue, then the due date moved later or cleared by an older edit or an import.
      overdueMoved: await bill({ dueDate: new Date(daysAgo(-14)), status: PayableStatus.OVERDUE }),
      overdueUndated: await bill({ dueDate: null as unknown as Date, status: PayableStatus.OVERDUE }),
      overdueMovedPartly: await bill({
        dueDate: new Date(daysAgo(-14)),
        status: PayableStatus.OVERDUE,
        paidAmount: 40,
      }),
      scheduled: await bill({ dueDate: new Date(daysAgo(-3)), status: PayableStatus.SCHEDULED }),
      archived: await bill({ dueDate: new Date(daysAgo(5)), status: PayableStatus.ARCHIVED }),
      paid: await bill({ dueDate: new Date(daysAgo(5)), status: PayableStatus.PAID, paidAmount: 1000 }),
    };
    const listed = async (status: PayableStatus) =>
      (await payables.findAll(workspaceId, { status, page: 1, limit: 20 } as never)).data
        .map(row => row.id)
        .sort();
    const buckets = {
      overdue: await listed(PayableStatus.OVERDUE),
      toPay: await listed(PayableStatus.TO_PAY),
      partlyPaid: await listed(PayableStatus.PARTIALLY_PAID),
      scheduled: await listed(PayableStatus.SCHEDULED),
      archived: await listed(PayableStatus.ARCHIVED),
      paid: await listed(PayableStatus.PAID),
    };

    expect(buckets).toEqual({
      overdue: [bills.partlyLate.id, bills.late.id].sort(),
      toPay: [bills.overdueMoved.id, bills.overdueUndated.id].sort(),
      partlyPaid: [bills.overdueMovedPartly.id],
      scheduled: [bills.scheduled.id],
      archived: [bills.archived.id],
      paid: [bills.paid.id],
    });
    const all = Object.values(buckets).flat();
    expect(new Set(all).size).toBe(Object.keys(bills).length);
    expect(all).toHaveLength(Object.keys(bills).length);

    const summary = await payables.getSummary(workspaceId, PayableDirection.PAYABLE);
    expect(summary.overdueCount).toBe(buckets.overdue.length);
    expect(summary.toPayCount).toBe(
      buckets.toPay.length + buckets.partlyPaid.length + buckets.scheduled.length,
    );
  });

  it('takes back the wallet transaction a payment booked when the payment is undone, not a bank row', async () => {
    const fromWallet = await bill();
    await payables.addPayment(fromWallet.id, workspaceId, userId, {
      amount: 300,
      payFromWalletId: walletId,
      categoryId,
      paidOn: daysAgo(1),
    });
    const [own] = await payables.listPayments(fromWallet.id, workspaceId);

    await payables.removePayment(fromWallet.id, own.id, workspaceId);

    expect(await txRepo.existsBy({ id: own.transactionId as string })).toBe(false);

    const byBank = await bill();
    const wire = await transaction({ amount: 300, debit: 300 });
    await payables.addPayment(byBank.id, workspaceId, userId, { amount: 300, linkedTransactionId: wire.id });
    const [linked] = await payables.listPayments(byBank.id, workspaceId);

    await payables.removePayment(byBank.id, linked.id, workspaceId);

    expect(await txRepo.existsBy({ id: wire.id })).toBe(true);
  });

  /** A 300 payment from the wallet, and the payment and row it made. */
  const walletPayment = async () => {
    const payable = await bill();
    await payables.addPayment(payable.id, workspaceId, userId, {
      amount: 300,
      payFromWalletId: walletId,
      categoryId,
      paidOn: daysAgo(1),
    });
    const [own] = await payables.listPayments(payable.id, workspaceId);
    return { payable, own, ownId: own.transactionId as string };
  };

  it('never deletes a bank row the payment was linked to after its own row was deleted', async () => {
    const { payable, own, ownId } = await walletPayment();
    await txRepo.delete({ id: ownId });
    const bankRow = await transaction({ amount: 300, debit: 300 });
    await new UnbookedPaymentsService(paymentRepo).linkUnbooked(workspaceId);
    expect((await paymentRepo.findOneByOrFail({ id: own.id })).transactionId).toBe(bankRow.id);

    await payables.removePayment(payable.id, own.id, workspaceId);

    expect(await txRepo.existsBy({ id: bankRow.id })).toBe(true);
  });

  it('lets a bank row flagged as a copy of the own row count again, and takes back every split part', async () => {
    const copied = await walletPayment();
    const copy = await transaction({ amount: 300, debit: 300, isDuplicate: true, duplicateOfId: copied.ownId });
    await payables.removePayment(copied.payable.id, copied.own.id, workspaceId);
    expect(await txRepo.findOneByOrFail({ id: copy.id })).toMatchObject({ isDuplicate: false, duplicateOfId: null });

    const split = await walletPayment();
    const group = randomUUID();
    await txRepo.update({ id: split.ownId }, { splitGroupId: group, amount: 200, debit: 200 });
    const part = await transaction({ statementId: null, amount: 100, debit: 100, splitGroupId: group, walletId });
    await payables.removePayment(split.payable.id, split.own.id, workspaceId);
    expect(await txRepo.existsBy({ id: part.id })).toBe(false);
  });

  it('refuses to undo a payment whose own transaction is on a filed return', async () => {
    const payable = await bill();
    await payables.addPayment(payable.id, workspaceId, userId, {
      amount: 200,
      payFromWalletId: walletId,
      categoryId,
      paidOn: daysAgo(1),
    });
    const [own] = await payables.listPayments(payable.id, workspaceId);
    await txRepo.update({ id: own.transactionId as string }, { taxAmount: 0, taxLocked: true });

    expect((await errorOf(payables.removePayment(payable.id, own.id, workspaceId)))?.status).toBe(409);
    expect(await payables.listPayments(payable.id, workspaceId)).toHaveLength(1);
  });

  it('closes a bill paid in instalments when the rest is marked paid, each way', async () => {
    // A first instalment from the wallet: the bill links that transaction.
    const instalment = { amount: 400, payFromWalletId: walletId, categoryId, paidOn: daysAgo(3) };

    const plain = await bill();
    await payables.addPayment(plain.id, workspaceId, userId, instalment);
    const marked = await payables.markAsPaid(plain.id, workspaceId, userId, { paidOn: daysAgo(1) });
    expect(marked.status).toBe(PayableStatus.PAID);
    expect(Number(marked.paidAmount)).toBe(1000);
    // The rest is a payment of its own, with no transaction: not the instalment's.
    const rest = (await payables.listPayments(plain.id, workspaceId)).find(p => Number(p.amount) === 600);
    expect(rest?.transactionId).toBeNull();

    const fromWallet = await bill();
    await payables.addPayment(fromWallet.id, workspaceId, userId, instalment);
    const cash = await payables.markAsPaid(fromWallet.id, workspaceId, userId, {
      payFromWalletId: walletId,
      categoryId,
      paidOn: daysAgo(1),
    });
    expect(cash.status).toBe(PayableStatus.PAID);
    const restRow = (await payables.listPayments(fromWallet.id, workspaceId)).find(p => Number(p.amount) === 600);
    const booked = await txRepo.findOneByOrFail({ id: restRow?.transactionId as string });
    expect(Number(booked.amount)).toBe(600);

    const byRow = await bill();
    await payables.addPayment(byRow.id, workspaceId, userId, instalment);
    const wire = await transaction({ amount: 600, debit: 600 });
    const linked = await payables.markAsPaid(byRow.id, workspaceId, userId, { linkedTransactionId: wire.id });
    expect(linked.status).toBe(PayableStatus.PAID);
    expect((await payables.listPayments(byRow.id, workspaceId)).map(p => p.transactionId)).toContain(wire.id);
  });

  it('changes nothing when a paid bill is marked paid again, from any source', async () => {
    const payable = await bill();
    await payables.markAsPaid(payable.id, workspaceId, userId, {});

    await payables.markAsPaid(payable.id, workspaceId, userId, {});
    await payables.markAsPaid(payable.id, workspaceId, userId, { payFromWalletId: walletId, categoryId });

    const payments = await payables.listPayments(payable.id, workspaceId);
    expect(payments.map(p => Number(p.amount))).toEqual([1000]);
  });

  it('records a cash instalment as a wallet transaction', async () => {
    const payable = await bill({ amount: 1000 });

    const paid = await payables.addPayment(payable.id, workspaceId, userId, {
      amount: 250,
      payFromWalletId: walletId,
      categoryId,
      paidOn: daysAgo(1),
    });

    expect(paid.status).toBe(PayableStatus.PARTIALLY_PAID);
    const [payment] = await payables.listPayments(payable.id, workspaceId);
    const recorded = await txRepo.findOneByOrFail({ id: payment.transactionId as string });
    expect(Number(recorded.amount)).toBe(250);
    expect(recorded.walletId).toBe(walletId);
  });

  it('offers a part-spent transaction again, but not one already used up', async () => {
    const wire = await transaction({ amount: 1000, debit: 1000 });
    const first = await bill({ amount: 400 });
    await payables.addPayment(first.id, workspaceId, userId, {
      amount: 400,
      linkedTransactionId: wire.id,
    });

    // 600 of the wire is still unallocated, so it is a candidate for the rest.
    const second = await bill({ amount: 600 });
    expect(
      (await payables.findPaymentCandidates(second.id, workspaceId)).map(row => row.id),
    ).toContain(wire.id);

    await payables.addPayment(second.id, workspaceId, userId, {
      amount: 600,
      linkedTransactionId: wire.id,
    });

    const third = await bill({ amount: 100 });
    expect(
      (await payables.findPaymentCandidates(third.id, workspaceId)).map(row => row.id),
    ).not.toContain(wire.id);
  });

  it('counts what a payment took from the row without the fee the processor kept', async () => {
    // 1000 left the account; the bill got 1000 of which 29 was a fee, so 29 is still free.
    const wire = await transaction({ amount: 1000, debit: 1000 });
    const first = await bill({ amount: 1000 });
    await payables.addPayment(first.id, workspaceId, userId, {
      amount: 1000,
      feeAmount: 29,
      linkedTransactionId: wire.id,
    });

    const second = await bill({ amount: 29 });

    expect((await payables.suggestAllocation(workspaceId, wire.id)).available).toBe(29);
    expect(
      (await payables.findPaymentCandidates(second.id, workspaceId)).map(row => row.id),
    ).toContain(wire.id);
  });

  it('suggests a transaction smaller than the bill, closest amount first', async () => {
    const payable = await bill({ amount: 1000 });
    const near = await transaction({ amount: 950, debit: 950 });
    const small = await transaction({ amount: 100, debit: 100 });

    const candidates = await payables.findPaymentCandidates(payable.id, workspaceId);

    // The old rule required an exact match and would have offered neither.
    expect(candidates.map(row => row.id).slice(0, 2)).toEqual([near.id, small.id]);
  });
  it('splits one wire of 18 450 across the four bills that add up to it', async () => {
    const amounts = [4200, 6150.5, 5099.5, 3000];
    const bills = [];
    for (const [index, amount] of amounts.entries()) {
      bills.push(await bill({ amount, dueDate: new Date(daysAgo(30 - index)) }));
    }
    // A fifth bill, newer and not part of the sum: it must stay out of it.
    const untouched = await bill({ amount: 777, dueDate: new Date(daysAgo(1)) });
    const wire = await transaction({ amount: 18_450, debit: 18_450 });

    const suggestion = await payables.suggestAllocation(workspaceId, wire.id);

    expect(suggestion.exact).toBe(true);
    expect(suggestion.unallocated).toBe(0);
    expect(suggestion.allocations.map(row => row.payableId).sort()).toEqual(
      bills.map(row => row.id).sort(),
    );
    expect(suggestion.allocations.map(row => row.payableId)).not.toContain(untouched.id);
    expect(suggestion.allocations.every(row => row.partial === false)).toBe(true);

    // Confirming the proposal settles all four and leaves nothing on the wire.
    const settled = await payables.allocateTransaction(workspaceId, userId, {
      transactionId: wire.id,
      allocations: suggestion.allocations.map(row => ({
        payableId: row.payableId,
        amount: row.amount,
      })),
    });
    expect(settled.map(row => row.status)).toEqual([
      PayableStatus.PAID,
      PayableStatus.PAID,
      PayableStatus.PAID,
      PayableStatus.PAID,
    ]);
    expect((await payables.suggestAllocation(workspaceId, wire.id)).available).toBe(0);
  });

  it('pays the oldest bills first when nothing adds up exactly', async () => {
    const oldest = await bill({ amount: 300, dueDate: new Date(daysAgo(20)) });
    const middle = await bill({ amount: 300, dueDate: new Date(daysAgo(10)) });
    const newest = await bill({ amount: 300, dueDate: new Date(daysAgo(1)) });
    const wire = await transaction({ amount: 450, debit: 450 });

    const suggestion = await payables.suggestAllocation(workspaceId, wire.id);

    expect(suggestion.exact).toBe(false);
    expect(suggestion.unallocated).toBe(0);
    expect(suggestion.allocations).toEqual([
      expect.objectContaining({ payableId: oldest.id, amount: 300, partial: false }),
      expect.objectContaining({ payableId: middle.id, amount: 150, partial: true }),
    ]);
    expect(suggestion.allocations.map(row => row.payableId)).not.toContain(newest.id);
  });

  it('proposes nothing when the money has no open bill to go to', async () => {
    const paid = await bill({ amount: 500 });
    await payables.addPayment(paid.id, workspaceId, userId, { amount: 500 });
    const wire = await transaction({ amount: 500, debit: 500 });

    const suggestion = await payables.suggestAllocation(workspaceId, wire.id);

    expect(suggestion.allocations).toEqual([]);
    expect(suggestion.unallocated).toBe(500);
  });
});
