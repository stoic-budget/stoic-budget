/**
 * Integration test — money marked received before it shows up, against a real Postgres.
 *
 * "Mark received" without a wallet or a bank row records the payment but books
 * no transaction: the money is expected to arrive with the bank statement, and
 * booking it now would count it twice then. Until it arrives the payment is
 * "not in an account yet" — the summary and the list say so. When a row of the
 * same money turns up (same currency and side, the amount the bank received,
 * within a week), the payment is linked to it, so the income appears exactly
 * once. The same happens when the row is already there at the time of marking.
 */
import { randomUUID } from 'node:crypto';
import type { HttpException } from '@nestjs/common';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Test } from '@nestjs/testing';
import { Client } from 'pg';
import { DataSource, type EntityManager, type Repository } from 'typeorm';

import * as entityIndex from '../../src/entities';
import {
  AuditEvent,
  BankName,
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
  WorkspaceMember,
} from '../../src/entities';
import { AuditService } from '../../src/modules/audit/audit.service';
import { ExchangeRatesService } from '../../src/modules/exchange-rates/exchange-rates.service';
import { LedgerAccountsService } from '../../src/modules/ledger/ledger-accounts.service';
import { LedgerPostingService } from '../../src/modules/ledger/ledger-posting.service';
import { NotificationsService } from '../../src/modules/notifications/notifications.service';
import { PayablesService } from '../../src/modules/payables/payables.service';
import { unmarkDuplicate } from '../../src/modules/transactions/helpers/unmark-duplicate';
import { PayablesExportService } from '../../src/modules/payables/payables-export.service';
import { UnbookedPaymentsService } from '../../src/modules/payables/unbooked-payments.service';
import { WorkspaceCurrencyService } from '../../src/modules/workspaces/workspace-currency.service';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_unbooked_${process.pid}`;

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

describe('payments marked received before the money shows up (real Postgres)', () => {
  vi.setConfig({ testTimeout: 180_000 });

  let dataSource: DataSource;
  let payables: PayablesService;
  let unbooked: UnbookedPaymentsService;
  let txRepo: Repository<Transaction>;
  let payableRepo: Repository<Payable>;
  let paymentRepo: Repository<PayablePayment>;
  let workspaceId: string;
  let otherWorkspaceId: string;
  let userId: string;
  let statementId: string;
  let walletId: string;
  // Writes the trail as the service would: a move reads it back.
  const audited = vi.fn(async (event: Partial<AuditEvent>, manager: EntityManager) =>
    manager.getRepository(AuditEvent).insert({ ...event, actorLabel: 'Tester', diff: null }),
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

  const receivable = (fields: Partial<Payable> = {}) =>
    payableRepo.save(
      payableRepo.create({
        workspaceId,
        createdById: userId,
        vendor: 'Logika',
        amount: 410,
        currency: 'USD',
        direction: PayableDirection.RECEIVABLE,
        dueDate: new Date('2026-09-29'),
        status: PayableStatus.OVERDUE,
        ...fields,
      }),
    );

  /** A bank row as an imported statement leaves it: not confirmed yet. */
  const bankRow = (fields: Partial<Transaction> = {}) =>
    txRepo.save(
      txRepo.create({
        workspaceId,
        statementId,
        transactionDate: new Date('2026-10-18'),
        counterpartyName: 'LOGIKA SRO',
        paymentPurpose: 'Invoice 7',
        currency: 'USD',
        transactionType: TransactionType.INCOME,
        amount: 410,
        credit: 410,
        debit: null,
        isVerified: false,
        ...fields,
      }),
    );

  const markReceived = (id: string) =>
    payables.markAsPaid(id, workspaceId, userId, { paidOn: '2026-10-16' } as never);

  const paymentOf = (payableId: string) => paymentRepo.findOneByOrFail({ payableId });

  beforeAll(async () => {
    const admin = new Client({ connectionString: scratchUrl('postgres') });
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
        WorkspaceCurrencyService,
        LedgerPostingService,
        LedgerAccountsService,
        { provide: ExchangeRatesService, useValue: { getRateQuote: vi.fn(), getRate: vi.fn(async () => 1) } },
        { provide: NotificationsService, useValue: { createForWorkspaceMembers: vi.fn() } },
        { provide: AuditService, useValue: { createEvent: audited } },
        { provide: PayablesExportService, useValue: {} },
        ...ENTITIES.map(entity => ({
          provide: getRepositoryToken(entity),
          useValue: dataSource.getRepository(entity),
        })),
      ],
    }).compile();
    payables = moduleRef.get(PayablesService);
    unbooked = moduleRef.get(UnbookedPaymentsService);
    txRepo = dataSource.getRepository(Transaction);
    payableRepo = dataSource.getRepository(Payable);
    paymentRepo = dataSource.getRepository(PayablePayment);

    const workspaces = dataSource.getRepository(Workspace);
    workspaceId = (await workspaces.save({ name: 'Unbooked WS', currency: 'USD' })).id;
    otherWorkspaceId = (await workspaces.save({ name: 'Other WS', currency: 'USD' })).id;
    userId = (
      await dataSource.getRepository(User).save(
        dataSource.getRepository(User).create({
          email: `unbooked-${randomUUID()}@example.com`,
          passwordHash: 'x',
          name: 'Unbooked Tester',
          workspaceId,
        }),
      )
    ).id;
    walletId = (
      await dataSource
        .getRepository(Wallet)
        .save({ userId, workspaceId, name: 'Cash', currency: 'USD' })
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
          currency: 'USD',
        }),
      )
    ).id;
  });

  afterAll(async () => {
    await dataSource?.destroy();
    const admin = new Client({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  });

  beforeEach(async () => {
    await paymentRepo.query('DELETE FROM payable_payments');
    await payableRepo.query('DELETE FROM payables');
    await txRepo.query('DELETE FROM transactions');
  });

  it('links the payment to the bank row when the statement arrives', async () => {
    const bill = await receivable();
    await markReceived(bill.id);
    expect((await paymentOf(bill.id)).transactionId).toBeNull();

    const row = await bankRow();
    expect(await unbooked.linkUnbooked(workspaceId)).toBe(1);

    expect((await paymentOf(bill.id)).transactionId).toBe(row.id);
    expect((await payableRepo.findOneByOrFail({ id: bill.id })).linkedTransactionId).toBe(row.id);
  });

  it('links at once when the bank row is already there', async () => {
    const row = await bankRow({ transactionDate: new Date('2026-10-14') });
    const bill = await receivable();

    await markReceived(bill.id);

    expect((await paymentOf(bill.id)).transactionId).toBe(row.id);
  });

  it('matches what the bank received, after the processor fee', async () => {
    const bill = await receivable({ amount: 100 });
    await payables.addPayment(bill.id, workspaceId, userId, {
      amount: 100,
      feeAmount: 3,
      paidOn: '2026-10-16',
    } as never);
    const full = await bankRow({ amount: 100, credit: 100 });
    const net = await bankRow({ amount: 97, credit: 97 });

    await unbooked.linkUnbooked(workspaceId);

    expect((await paymentOf(bill.id)).transactionId).toBe(net.id);
    expect(full.id).not.toBe(net.id);
  });

  it('links a bill to spending and a receivable to income only', async () => {
    const bill = await receivable({ direction: PayableDirection.PAYABLE, vendor: 'Hosting' });
    await markReceived(bill.id);
    await bankRow(); // income of the same amount
    const spending = await bankRow({
      transactionType: TransactionType.EXPENSE,
      credit: null,
      debit: 410,
    });

    await unbooked.linkUnbooked(workspaceId);

    expect((await paymentOf(bill.id)).transactionId).toBe(spending.id);
  });

  it('leaves alone what is not the same money', async () => {
    const bill = await receivable();
    await markReceived(bill.id);
    const other = await receivable({ vendor: 'Other client', amount: 999 });
    await bankRow({ currency: 'EUR' });
    await bankRow({ transactionDate: new Date('2026-10-30') }); // two weeks later
    await bankRow({ isDuplicate: true });
    await bankRow({ transferPairId: randomUUID() });
    await bankRow({ workspaceId: otherWorkspaceId, statementId: null });
    // Already the payment of another bill.
    const taken = await bankRow();
    await payableRepo.update({ id: other.id }, { linkedTransactionId: taken.id });

    expect(await unbooked.linkUnbooked(workspaceId)).toBe(0);
    expect((await paymentOf(bill.id)).transactionId).toBeNull();
  });

  it('gives one row to one payment, the closest in date', async () => {
    const first = await receivable({ amount: 90, vendor: 'HoldYou' });
    const second = await receivable({ amount: 90, vendor: 'HoldYou' });
    await markReceived(first.id);
    await payables.markAsPaid(second.id, workspaceId, userId, { paidOn: '2026-10-12' } as never);
    const row = await bankRow({ amount: 90, credit: 90, transactionDate: new Date('2026-10-17') });

    await unbooked.linkUnbooked(workspaceId);

    expect((await paymentOf(first.id)).transactionId).toBe(row.id);
    expect((await paymentOf(second.id)).transactionId).toBeNull();
  });

  it('says how much received money is not in an account yet', async () => {
    const waiting = await receivable();
    await markReceived(waiting.id);
    // Set paid by hand before payments were recorded: no payment, no transaction.
    const legacy = await receivable({ vendor: 'Sold a laptop', amount: 50, status: PayableStatus.PAID });
    const booked = await receivable({ vendor: 'Booked', amount: 70 });
    await markReceived(booked.id);
    await bankRow({ amount: 70, credit: 70 });
    await unbooked.linkUnbooked(workspaceId);

    const summary = await payables.getSummary(workspaceId, PayableDirection.RECEIVABLE);
    expect(summary).toMatchObject({ paidTotal: 530, unbookedTotal: 460, unbookedCount: 2 });

    const { data } = await payables.findAll(workspaceId, {
      direction: 'receivable',
      page: 1,
      limit: 20,
    } as never);
    const unbookedOf = (id: string) => data.find(item => item.id === id)?.unbookedAmount;
    expect(unbookedOf(waiting.id)).toBe('410.00');
    expect(unbookedOf(legacy.id)).toBe('50.00');
    expect(unbookedOf(booked.id)).toBe('0.00');
  });

  describe('money taken from a wallet', () => {
    it('takes only what is still owed when the rest is marked paid from a wallet', async () => {
      const bill = await receivable({ direction: PayableDirection.PAYABLE, vendor: 'ACME Store', amount: 100 });
      await payables.addPayment(bill.id, workspaceId, userId, { amount: 40 });

      const paid = await payables.markAsPaid(bill.id, workspaceId, userId, {
        payFromWalletId: walletId,
        paidOn: '2026-10-16',
      } as never);

      expect(paid.status).toBe(PayableStatus.PAID);
      const row = await txRepo.findOneByOrFail({ id: paid.linkedTransactionId as string });
      expect(row).toMatchObject({ walletId, debit: '60.00' });
    });

    it('puts into the wallet what arrived: the payment less the fee', async () => {
      const bill = await receivable({ vendor: 'Member One', amount: 100 });

      await payables.addPayment(bill.id, workspaceId, userId, {
        amount: 100,
        feeAmount: 3,
        payFromWalletId: walletId,
      });

      const payment = await paymentOf(bill.id);
      expect(await txRepo.findOneByOrFail({ id: payment.transactionId as string })).toMatchObject({
        walletId,
        credit: '97.00',
      });
    });

    it('refuses a fee of the whole payment or more', async () => {
      const bill = await receivable({ vendor: 'Member One', amount: 100 });

      expect(
        await errorOf(
          payables.addPayment(bill.id, workspaceId, userId, {
            amount: 10,
            feeAmount: 10,
            payFromWalletId: walletId,
          }),
        ),
      ).toEqual({ status: 400, code: 'PAYABLE_FEE_NOT_BELOW_PAYMENT' });
    });

    it('takes nothing from a wallet for a bill already paid in full', async () => {
      const bill = await receivable({ direction: PayableDirection.PAYABLE, vendor: 'ACME Store', amount: 100 });
      await payables.addPayment(bill.id, workspaceId, userId, { amount: 100 });
      const walletRows = await txRepo.countBy({ walletId });

      // A repeat of a paid bill changes nothing (#660): no empty wallet row either.
      const again = await payables.markAsPaid(bill.id, workspaceId, userId, {
        payFromWalletId: walletId,
      } as never);

      expect(again.status).toBe(PayableStatus.PAID);
      expect(await txRepo.countBy({ walletId })).toBe(walletRows);
      expect((await payables.listPayments(bill.id, workspaceId)).map(p => Number(p.amount))).toEqual([100]);
    });
  });

  describe('an account kept in another currency than the bill', () => {
    const shekels = async (name = 'Shekels') =>
      (await dataSource.getRepository(Wallet).save({ userId, workspaceId, name, currency: 'ILS' }))
        .id;

    afterEach(async () => {
      await txRepo.query('DELETE FROM transactions');
      await dataSource.getRepository(Wallet).delete({ workspaceId, currency: 'ILS' });
    });

    const marked = async () => {
      const bill = await receivable({ amount: 300 });
      await markReceived(bill.id);
      return { bill, payment: await paymentOf(bill.id) };
    };
    const book = (billId: string, paymentId: string, dto: Record<string, unknown>) =>
      payables.bookPayment(billId, paymentId, workspaceId, userId, dto as never);
    const rowOf = async (billId: string) =>
      txRepo.findOneByOrFail({ id: (await paymentOf(billId)).transactionId as string });

    it('books what arrived in the account currency; the bill stays paid in its own', async () => {
      const ils = await shekels();
      const { bill, payment } = await marked();

      await book(bill.id, payment.id, { payFromWalletId: ils, walletAmount: 1100.5 });

      expect(await rowOf(bill.id)).toMatchObject({
        walletId: ils,
        currency: 'ILS',
        credit: '1100.50',
      });
      expect(await payableRepo.findOneByOrFail({ id: bill.id })).toMatchObject({
        status: PayableStatus.PAID,
        paidAmount: '300.00',
      });
      expect((await payables.listPayments(bill.id, workspaceId))[0]).toMatchObject({
        ownTransaction: true,
        walletId: ils,
        accountCurrency: 'ILS',
      });
    });

    it('refuses without the amount that arrived, and books nothing', async () => {
      const ils = await shekels();
      const { bill, payment } = await marked();

      expect(await errorOf(book(bill.id, payment.id, { payFromWalletId: ils }))).toEqual({
        status: 400,
        code: 'PAYABLE_WALLET_CURRENCY_MISMATCH',
      });
      expect((await paymentOf(bill.id)).transactionId).toBeNull();
    });

    it('moves a booked payment to another account and back, on the same row', async () => {
      const ils = await shekels();
      const { bill, payment } = await marked();
      await book(bill.id, payment.id, { payFromWalletId: walletId });
      const first = await rowOf(bill.id);

      await book(bill.id, payment.id, { payFromWalletId: ils, walletAmount: 1100 });
      expect(await rowOf(bill.id)).toMatchObject({ id: first.id, walletId: ils, credit: '1100.00' });

      // Another account in that currency: the amount already there stands.
      const other = await shekels('Second');
      await book(bill.id, payment.id, { payFromWalletId: other });
      expect(await rowOf(bill.id)).toMatchObject({ walletId: other, credit: '1100.00' });

      await book(bill.id, payment.id, { inHand: true });
      expect(await rowOf(bill.id)).toMatchObject({
        id: first.id,
        walletId: null,
        currency: 'USD',
        credit: '300.00',
      });
      expect(await txRepo.count()).toBe(1);
    });

    it('spends a converted row on one bill only', async () => {
      const ils = await shekels();
      const { bill, payment } = await marked();
      await book(bill.id, payment.id, { payFromWalletId: ils, walletAmount: 1100 });
      const row = await rowOf(bill.id);
      const rent = await receivable({ amount: 800, currency: 'ILS', vendor: 'Member One' });

      expect(await payables.findPaymentCandidates(rent.id, workspaceId)).toEqual([]);
      expect(
        await errorOf(
          payables.addPayment(rent.id, workspaceId, userId, {
            amount: 800,
            linkedTransactionId: row.id,
          }),
        ),
      ).toEqual({ status: 400, code: 'PAYABLE_PAYMENT_SHORT' });
    });

    it('keeps an amount corrected by hand between accounts of one currency', async () => {
      const second = (
        await dataSource
          .getRepository(Wallet)
          .save({ userId, workspaceId, name: 'Second dollars', currency: 'USD' })
      ).id;
      const { bill, payment } = await marked();
      await book(bill.id, payment.id, { payFromWalletId: walletId });
      await txRepo.update({ id: (await rowOf(bill.id)).id }, { amount: 301.5, credit: 301.5 });

      await book(bill.id, payment.id, { payFromWalletId: second });

      expect(await rowOf(bill.id)).toMatchObject({ walletId: second, credit: '301.50' });
      await txRepo.query('DELETE FROM transactions');
      await dataSource.getRepository(Wallet).delete({ id: second });
    });

    it.each([
      ['split into parts', { splitGroupId: randomUUID() }],
      ['paired as a transfer', { transferPairId: randomUUID() }],
      ['on a filed tax return', { taxLocked: true, taxAmount: 0 }],
    ])('does not move a row %s', async (_, change) => {
      const ils = await shekels();
      const { bill, payment } = await marked();
      await book(bill.id, payment.id, { payFromWalletId: walletId });
      await txRepo.update({ id: (await rowOf(bill.id)).id }, change);

      expect(
        (await errorOf(book(bill.id, payment.id, { payFromWalletId: ils, walletAmount: 1100 })))
          ?.status,
      ).toBe(409);
      expect(await rowOf(bill.id)).toMatchObject({ walletId, currency: 'USD' });
    });

    it('does not move a row another bill stands on', async () => {
      const ils = await shekels();
      const { bill, payment } = await marked();
      await book(bill.id, payment.id, { payFromWalletId: walletId });
      const other = await receivable({ amount: 5, vendor: 'Member One' });
      await paymentRepo.insert({
        payableId: other.id,
        workspaceId,
        amount: 5,
        paidOn: '2026-10-16',
        transactionId: (await rowOf(bill.id)).id,
      });

      expect(
        await errorOf(book(bill.id, payment.id, { payFromWalletId: ils, walletAmount: 1100 })),
      ).toEqual({ status: 409, code: 'PAYABLE_ALREADY_LINKED' });
    });

    it('keeps the amount while money paid back is linked to the row', async () => {
      const ils = await shekels();
      const { bill, payment } = await marked();
      await book(bill.id, payment.id, { payFromWalletId: walletId });
      await bankRow({
        statementId: null,
        amount: 10,
        credit: 10,
        reimbursementOfId: (await rowOf(bill.id)).id,
      });

      expect(
        await errorOf(book(bill.id, payment.id, { payFromWalletId: ils, walletAmount: 1100 })),
      ).toEqual({ status: 409, code: 'TRANSACTION_REIMBURSEMENT_LINKED_EDIT' });
    });

    it('saves the moved row where its subscribers see it, so its tax is worked out again', async () => {
      const ils = await shekels();
      const { bill, payment } = await marked();
      await book(bill.id, payment.id, { payFromWalletId: walletId });
      const seen: string[] = [];
      const listener = {
        listenTo: () => Transaction,
        beforeUpdate: (event: { entity?: { currency?: string } }) => {
          seen.push(String(event.entity?.currency));
        },
      };
      dataSource.subscribers.push(listener);

      await book(bill.id, payment.id, { payFromWalletId: ils, walletAmount: 1100 });

      dataSource.subscribers.splice(dataSource.subscribers.indexOf(listener), 1);
      expect(seen).toContain('ILS');
    });

    const moveToShekels = async (billId: string, paymentId: string) =>
      book(billId, paymentId, { payFromWalletId: await shekels(), walletAmount: 1100 });

    it('does not move a row from a statement, one the app did not record, or a loan bill', async () => {
      const { bill, payment } = await marked();
      await book(bill.id, payment.id, { payFromWalletId: walletId });
      const { id } = await rowOf(bill.id);
      const refused = async () =>
        (await errorOf(moveToShekels(bill.id, payment.id)))?.code;
      const reset = () => dataSource.getRepository(Wallet).delete({ workspaceId, currency: 'ILS' });

      await txRepo.update({ id }, { statementId });
      expect(await refused()).toBe('PAYABLE_ALREADY_LINKED');
      await txRepo.update({ id }, { statementId: null });
      await reset();

      await paymentRepo.update({ id: payment.id }, { ownTransaction: false });
      expect(await refused()).toBe('PAYABLE_ALREADY_LINKED');
      await paymentRepo.update({ id: payment.id }, { ownTransaction: true });
      await reset();

      await payableRepo.update({ id: bill.id }, { loanWalletId: walletId });
      expect(await refused()).toBe('PAYABLE_ALREADY_LINKED');
      expect(await rowOf(bill.id)).toMatchObject({ walletId, currency: 'USD' });
    });

    it('leaves another member’s private row where it is', async () => {
      const owner = await dataSource
        .getRepository(WorkspaceMember)
        .save({ workspaceId, userId });
      const { bill, payment } = await marked();
      await book(bill.id, payment.id, { payFromWalletId: walletId });
      await txRepo.update(
        { id: (await rowOf(bill.id)).id },
        { isPrivate: true, ownerMemberId: owner.id },
      );
      const ils = await shekels();
      const dto = { payFromWalletId: ils, walletAmount: 1100 };

      expect(
        await errorOf(
          payables.bookPayment(bill.id, payment.id, workspaceId, userId, dto as never, randomUUID()),
        ),
      ).toEqual({ status: 404, code: 'TRANSACTION_NOT_FOUND' });
      expect(await rowOf(bill.id)).toMatchObject({ walletId, currency: 'USD' });

      await payables.bookPayment(bill.id, payment.id, workspaceId, userId, dto as never, owner.id);
      expect(await rowOf(bill.id)).toMatchObject({ walletId: ils, currency: 'ILS' });
      await dataSource.getRepository(WorkspaceMember).delete({ id: owner.id });
    });

    /** A bank copy of `id`, flagged as an import or Review leaves it. */
    const copyOf = (id: string, fields: Partial<Transaction>) =>
      bankRow({ amount: 300, credit: 300, isDuplicate: true, duplicateOfId: id, ...fields });
    const flagged = async (row: Transaction) =>
      (await txRepo.findOneByOrFail({ id: row.id })).isDuplicate;

    it('counts again only the copies on the account the row left, and keeps what it was', async () => {
      const ils = await shekels();
      const trashed = await dataSource.getRepository(Statement).save(
        dataSource.getRepository(Statement).create({
          userId,
          workspaceId,
          fileName: 'old.pdf',
          filePath: '/tmp/old.pdf',
          fileType: FileType.PDF,
          fileSize: 1,
          fileHash: randomUUID(),
          bankName: BankName.OTHER,
          status: StatementStatus.COMPLETED,
          currency: 'USD',
          deletedAt: new Date(),
        }),
      );
      const { bill, payment } = await marked();
      await book(bill.id, payment.id, { payFromWalletId: walletId });
      const { id } = await rowOf(bill.id);
      const left = await copyOf(id, { walletId });
      const stays = [
        await copyOf(id, { walletId: ils }),
        await copyOf(id, {}),
        await copyOf(id, { walletId, taxLocked: true, taxAmount: 0 }),
        await copyOf(id, { walletId, statementId: trashed.id }),
      ];
      audited.mockClear();

      await book(bill.id, payment.id, { payFromWalletId: ils, walletAmount: 1100 });

      expect(await flagged(left)).toBe(false);
      for (const copy of stays) {
        expect(await flagged(copy)).toBe(true);
      }
      expect(audited).toHaveBeenCalledTimes(1);
      expect(audited.mock.calls[0][0]).toMatchObject({
        entityId: id,
        actorId: userId,
        isUndoable: false,
        diff: { before: { walletId, currency: 'USD' }, after: { currency: 'ILS' } },
      });

      // Only the amount is corrected: the row leaves no account, so no copy comes back.
      await book(bill.id, payment.id, { payFromWalletId: ils, walletAmount: 1101 });
      expect(await flagged(stays[0])).toBe(true);
      await txRepo.query('DELETE FROM transactions');
      await dataSource.getRepository(Statement).delete({ id: trashed.id });
    });

    it('flags the copy again when the payment moves back, unless it was kept', async () => {
      const ils = await shekels();
      const { bill, payment } = await marked();
      await book(bill.id, payment.id, { payFromWalletId: walletId });
      const { id } = await rowOf(bill.id);
      const copy = await copyOf(id, { walletId });
      const away = () => book(bill.id, payment.id, { payFromWalletId: ils, walletAmount: 1100 });
      const back = () => book(bill.id, payment.id, { payFromWalletId: walletId });

      await away();
      expect(await flagged(copy)).toBe(false);
      // A new amount on the same account must not forget which account was left.
      await book(bill.id, payment.id, { payFromWalletId: ils, walletAmount: 1101 });
      await back();
      expect(await txRepo.findOneByOrFail({ id: copy.id })).toMatchObject({
        isDuplicate: true,
        duplicateOfId: id,
      });

      // Kept by the person as money of its own: the next moves leave it counted.
      await txRepo.update({ id: copy.id }, { isDuplicate: false, duplicateOfId: null });
      await away();
      await back();
      expect(await flagged(copy)).toBe(false);
    });

    /** A row an imported and approved statement left on the account. */
    const imported = (walletIdOf: string, fields: Partial<Transaction> = {}) =>
      bankRow({
        walletId: walletIdOf,
        currency: 'ILS',
        amount: 1100,
        credit: 1100,
        transactionDate: new Date('2026-10-17'),
        isVerified: true,
        ...fields,
      });

    it('counts the money once when the statement was imported before the payment', async () => {
      const ils = await shekels();
      const row = await imported(ils);
      const { bill, payment } = await marked();

      await book(bill.id, payment.id, { payFromWalletId: ils, walletAmount: 1100 });

      // The amount alone does not tell it from another purchase: Review asks.
      expect(await txRepo.findOneByOrFail({ id: row.id })).toMatchObject({
        isDuplicate: true,
        duplicateOfId: (await rowOf(bill.id)).id,
        isVerified: false,
      });
      await book(bill.id, payment.id, { payFromWalletId: walletId });
      expect(await txRepo.findOneByOrFail({ id: row.id })).toMatchObject({
        isDuplicate: false,
        isVerified: true,
      });
      await book(bill.id, payment.id, { payFromWalletId: ils, walletAmount: 1100 });
      expect(await flagged(row)).toBe(true);
    });

    it('keeps an approved row approved when the answer is that it is separate money', async () => {
      const ils = await shekels();
      const row = await imported(ils);
      const { bill, payment } = await marked();
      await book(bill.id, payment.id, { payFromWalletId: ils, walletAmount: 1100 });

      await unmarkDuplicate(txRepo, row.id, workspaceId, true);

      expect(await txRepo.findOneByOrFail({ id: row.id })).toMatchObject({
        isDuplicate: false,
        duplicateOfId: null,
        isVerified: true,
      });
    });

    it('takes no expense typed in by hand, though it is stored as a statement', async () => {
      const ils = await shekels();
      const row = await imported(ils);
      await dataSource
        .getRepository(Statement)
        .update({ id: statementId }, { parsingDetails: { detectedBy: 'manual-expense' } });
      const { bill, payment } = await marked();

      await book(bill.id, payment.id, { payFromWalletId: ils, walletAmount: 1100 });

      expect(await flagged(row)).toBe(false);
      await dataSource
        .getRepository(Statement)
        .update({ id: statementId }, { parsingDetails: null as never });
    });

    it('finds a statement imported while the payment was on another account', async () => {
      const ils = await shekels();
      const { bill, payment } = await marked();
      await book(bill.id, payment.id, { payFromWalletId: ils, walletAmount: 1100 });
      await book(bill.id, payment.id, { payFromWalletId: walletId });
      const row = await imported(ils);

      await book(bill.id, payment.id, { payFromWalletId: ils, walletAmount: 1100 });

      expect(await flagged(row)).toBe(true);
    });

    it('takes the statement row once the amount is corrected to the bank’s', async () => {
      const ils = await shekels();
      const row = await imported(ils);
      const { bill, payment } = await marked();
      await book(bill.id, payment.id, { payFromWalletId: ils, walletAmount: 1090 });
      expect(await flagged(row)).toBe(false);

      await book(bill.id, payment.id, { payFromWalletId: ils, walletAmount: 1100 });

      expect(await flagged(row)).toBe(true);
    });

    it('takes the statement row of the account a payment is moved to', async () => {
      const ils = await shekels();
      const row = await imported(ils);
      const { bill, payment } = await marked();
      await book(bill.id, payment.id, { payFromWalletId: walletId });

      await book(bill.id, payment.id, { payFromWalletId: ils, walletAmount: 1100 });

      expect(await flagged(row)).toBe(true);
    });

    it('leaves a bank row that is not the same money, or already spoken for, counted', async () => {
      const ils = await shekels();
      const spoken = await imported(ils);
      const rent = await receivable({ amount: 1100, currency: 'ILS', vendor: 'Member One' });
      await payables.addPayment(rent.id, workspaceId, userId, {
        amount: 1100,
        linkedTransactionId: spoken.id,
      });
      const others = [
        await imported(ils, { amount: 1099, credit: 1099 }),
        await imported(ils, { transactionDate: new Date('2026-10-25') }),
      ];
      const { bill, payment } = await marked();

      await book(bill.id, payment.id, { payFromWalletId: ils, walletAmount: 1100 });

      for (const row of [spoken, ...others]) {
        expect(await flagged(row)).toBe(false);
      }
    });

    it('offers nothing to share out of a converted row already on a bill', async () => {
      const { bill, payment } = await marked();
      await moveToShekels(bill.id, payment.id);

      expect(
        await payables.suggestAllocation(workspaceId, (await rowOf(bill.id)).id),
      ).toMatchObject({ available: 0, allocations: [] });
    });

    it('leaves a bank row on its own account', async () => {
      const row = await bankRow({ amount: 300, credit: 300 });
      const { bill, payment } = await marked();
      expect(payment.transactionId).toBe(row.id);

      expect(await errorOf(book(bill.id, payment.id, { payFromWalletId: walletId }))).toEqual({
        status: 409,
        code: 'PAYABLE_ALREADY_LINKED',
      });
      expect((await txRepo.findOneByOrFail({ id: row.id })).walletId).toBeNull();
    });
  });

  describe('booking the money of a payment marked without it', () => {
    it('books it into the wallet the cash went into, as income', async () => {
      const bill = await receivable();
      await markReceived(bill.id);
      const payment = await paymentOf(bill.id);

      await payables.bookPayment(bill.id, payment.id, workspaceId, userId, { payFromWalletId: walletId });

      const booked = await paymentOf(bill.id);
      expect(booked.transactionId).not.toBeNull();
      expect(await txRepo.findOneByOrFail({ id: booked.transactionId as string })).toMatchObject({
        walletId,
        transactionType: TransactionType.INCOME,
        credit: '410.00',
        isVerified: true,
      });
      expect((await unbooked.unbookedByPayable(workspaceId)).get(bill.id)).toBe(0);
    });

    it('books it to a bank row, one wire paying several bills up to its amount', async () => {
      const wire = await bankRow({ amount: 800, credit: 800, isVerified: true });
      const first = await receivable({ amount: 300, vendor: 'HoldYou' });
      await payables.addPayment(first.id, workspaceId, userId, {
        amount: 300,
        linkedTransactionId: wire.id,
      } as never);
      const second = await receivable();
      await markReceived(second.id);
      const payment = await paymentOf(second.id);

      await payables.bookPayment(second.id, payment.id, workspaceId, userId, {
        linkedTransactionId: wire.id,
      });

      expect((await paymentOf(second.id)).transactionId).toBe(wire.id);
    });

    it('refuses a row with less left on it than the payment', async () => {
      const wire = await bankRow({ amount: 800, credit: 800, isVerified: true });
      const first = await receivable({ amount: 500, vendor: 'Big client' });
      await payables.addPayment(first.id, workspaceId, userId, {
        amount: 500,
        linkedTransactionId: wire.id,
      } as never);
      const second = await receivable();
      await markReceived(second.id);
      const payment = await paymentOf(second.id);

      expect(
        await errorOf(
          payables.bookPayment(second.id, payment.id, workspaceId, userId, {
            linkedTransactionId: wire.id,
          }),
        ),
      ).toEqual({ status: 400, code: 'PAYABLE_PAYMENT_SHORT' });
      expect((await paymentOf(second.id)).transactionId).toBeNull();
    });

    // A sale paid in cash, hand to hand: no wallet to name, still income.
    it('books it as cash in hand, with no wallet', async () => {
      const bill = await receivable({ amount: 3500, currency: 'ILS', vendor: 'Sold Mac Mini' });
      await markReceived(bill.id);
      const payment = await paymentOf(bill.id);

      await payables.bookPayment(bill.id, payment.id, workspaceId, userId, { inHand: true });

      const booked = await paymentOf(bill.id);
      expect(await txRepo.findOneByOrFail({ id: booked.transactionId as string })).toMatchObject({
        walletId: null,
        statementId: null,
        currency: 'ILS',
        transactionType: TransactionType.INCOME,
        credit: '3500.00',
        isVerified: true,
      });
      expect((await unbooked.unbookedByPayable(workspaceId)).get(bill.id)).toBe(0);
    });

    it('marks it received in hand straight away', async () => {
      const bill = await receivable();

      await payables.markAsPaid(bill.id, workspaceId, userId, {
        inHand: true,
        paidOn: '2026-10-16',
      } as never);

      const payment = await paymentOf(bill.id);
      expect(payment.transactionId).not.toBeNull();
      expect(
        (await txRepo.findOneByOrFail({ id: payment.transactionId as string })).walletId,
      ).toBeNull();
    });

    it('takes cash in hand or a wallet, not both', async () => {
      const bill = await receivable();
      await markReceived(bill.id);
      const payment = await paymentOf(bill.id);

      expect(
        await errorOf(
          payables.bookPayment(bill.id, payment.id, workspaceId, userId, {
            inHand: true,
            payFromWalletId: walletId,
          }),
        ),
      ).toEqual({ status: 400, code: 'PAYABLE_PAYMENT_AMBIGUOUS' });
    });

    it('refuses what cannot be booked', async () => {
      const bill = await receivable();
      await markReceived(bill.id);
      const payment = await paymentOf(bill.id);

      expect(await errorOf(payables.bookPayment(bill.id, payment.id, workspaceId, userId, {}))).toEqual(
        { status: 400, code: 'PAYABLE_BOOK_NEEDS_SOURCE' },
      );
      await payables.bookPayment(bill.id, payment.id, workspaceId, userId, { payFromWalletId: walletId });
      expect(
        await errorOf(
          payables.bookPayment(bill.id, payment.id, workspaceId, userId, { payFromWalletId: walletId }),
        ),
      ).toEqual({ status: 409, code: 'PAYABLE_ALREADY_LINKED' });
      // A payment of another bill is not found through this one.
      const other = await receivable({ vendor: 'Other' });
      expect(
        (await errorOf(
          payables.bookPayment(other.id, payment.id, workspaceId, userId, { payFromWalletId: walletId }),
        ))?.status,
      ).toBe(404);
    });
  });
});
