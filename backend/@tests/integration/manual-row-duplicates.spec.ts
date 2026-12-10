/**
 * Integration test — a bank row repeating one booked by hand, against a real Postgres.
 *
 * A cash payment or an approved receipt is a transaction without a statement.
 * When the bank statement with the same payment arrives later, its row is the
 * same money: counting both would double the spending. The fingerprint does not
 * see it (it includes the account, and a hand-booked row has none), so the
 * statement's rows are compared with the hand-booked ones by currency, side,
 * amount and date. A repeat is kept, flagged as a suspected duplicate of the
 * hand-booked row, so it stays out of every figure and waits in Review.
 */
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Client } from 'pg';
import { DataSource, type Repository } from 'typeorm';

import * as entityIndex from '../../src/entities';
import {
  CryptoWallet,
  Transaction,
  TransactionType,
  User,
  Wallet,
  Workspace,
} from '../../src/entities';
import { ManualRowDuplicateService } from '../../src/modules/transactions/services/manual-row-duplicate.service';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_manual_dupes_${process.pid}`;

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

describe('a statement row repeating a hand-booked one (real Postgres)', () => {
  vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

  let dataSource: DataSource;
  let txRepo: Repository<Transaction>;
  let service: ManualRowDuplicateService;
  let workspaceId: string;
  let otherWorkspaceId: string;
  let walletId: string;
  let cryptoWalletId: string;

  /** A row as the parser hands it over: not saved yet, on the statement being read. */
  const draft = (fields: Partial<Transaction>) =>
    txRepo.create({
      workspaceId,
      transactionDate: new Date('2026-09-10T00:00:00'),
      counterpartyName: 'LIDL 1234',
      paymentPurpose: 'Card payment',
      currency: 'EUR',
      transactionType: TransactionType.EXPENSE,
      amount: 42.5,
      debit: 42.5,
      credit: null,
      isVerified: false,
      ...fields,
    });

  /** A row booked by hand earlier: no statement, confirmed. */
  const booked = (fields: Partial<Transaction>) =>
    txRepo.save(
      txRepo.create({
        workspaceId,
        transactionDate: new Date('2026-09-09T00:00:00'),
        counterpartyName: 'Lidl',
        paymentPurpose: 'Receipt',
        currency: 'EUR',
        transactionType: TransactionType.EXPENSE,
        amount: 42.5,
        debit: 42.5,
        credit: null,
        isVerified: true,
        ...fields,
      }),
    );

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
    txRepo = dataSource.getRepository(Transaction);
    service = new ManualRowDuplicateService(txRepo);

    const workspaces = dataSource.getRepository(Workspace);
    workspaceId = (await workspaces.save({ name: 'Dupes WS', currency: 'EUR' })).id;
    otherWorkspaceId = (await workspaces.save({ name: 'Other WS', currency: 'EUR' })).id;
    const userId = (
      await dataSource.getRepository(User).save(
        dataSource.getRepository(User).create({
          email: `dupes-${randomUUID()}@example.com`,
          passwordHash: 'x',
          name: 'Dupes Tester',
          workspaceId,
        }),
      )
    ).id;
    walletId = (
      await dataSource
        .getRepository(Wallet)
        .save({ userId, workspaceId, name: 'Cash', currency: 'EUR' })
    ).id;
    cryptoWalletId = (
      await dataSource.getRepository(CryptoWallet).save({ workspaceId, address: '0xabc' })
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
    await txRepo.query('DELETE FROM transactions');
  });

  it('flags the bank row of a payment already booked from its receipt', async () => {
    const receiptRow = await booked({});
    const bankRow = draft({});

    const flagged = await service.flagRepeats([bankRow], workspaceId);

    expect(flagged).toBe(1);
    expect(bankRow).toMatchObject({ isDuplicate: true, duplicateOfId: receiptRow.id });
  });

  it('matches income to income, within three days, in the same currency', async () => {
    await booked({ walletId, transactionType: TransactionType.INCOME, debit: null, credit: 300 });
    const sameDayIncome = draft({ transactionType: TransactionType.INCOME, debit: null, credit: 300 });
    const tooLate = draft({ transactionDate: new Date('2026-09-20T00:00:00') });
    const otherCurrency = draft({ currency: 'USD' });
    const otherAmount = draft({ debit: 42.49 });

    await service.flagRepeats([sameDayIncome, tooLate, otherCurrency, otherAmount], workspaceId);

    expect(sameDayIncome.isDuplicate).toBe(true);
    expect(tooLate.isDuplicate).toBeFalsy();
    expect(otherCurrency.isDuplicate).toBeFalsy();
    expect(otherAmount.isDuplicate).toBeFalsy();
  });

  it('pairs each hand-booked row with one bank row only', async () => {
    const receiptRow = await booked({});
    const first = draft({});
    const second = draft({ transactionDate: new Date('2026-09-11T00:00:00') });

    await service.flagRepeats([first, second], workspaceId);

    // Two coffees of the same price are two payments; one receipt covers one.
    expect(first).toMatchObject({ isDuplicate: true, duplicateOfId: receiptRow.id });
    expect(second.isDuplicate).toBeFalsy();
  });

  it('pairs as many as it can, whatever the order of the statement', async () => {
    const day = (value: string) => ({ transactionDate: new Date(`${value}T00:00:00`), debit: 50, amount: 50 });
    for (const order of [
      ['2026-09-09', '2026-09-12'],
      ['2026-09-12', '2026-09-09'],
    ]) {
      await txRepo.query('DELETE FROM transactions');
      await booked(day('2026-09-07'));
      await booked(day('2026-09-10'));
      const rows = order.map(value => draft(day(value)));

      expect(await service.flagRepeats(rows, workspaceId)).toBe(2);
      expect(new Set(rows.map(row => row.duplicateOfId)).size).toBe(2);
    }
  });

  it('flags the closest bank row, whatever the order of the statement', async () => {
    const day = (value: string) => ({ transactionDate: new Date(`${value}T00:00:00`), debit: 50, amount: 50 });
    for (const order of [
      ['2026-09-12', '2026-09-10'],
      ['2026-09-10', '2026-09-12'],
    ]) {
      await txRepo.query('DELETE FROM transactions');
      const receiptRow = await booked(day('2026-09-10'));
      const rows = order.map(value => draft(day(value)));
      await service.flagRepeats(rows, workspaceId);
      const sameDay = rows[order.indexOf('2026-09-10')];
      expect(sameDay).toMatchObject({ isDuplicate: true, duplicateOfId: receiptRow.id });
      expect(rows.filter(row => row.isDuplicate)).toHaveLength(1);
    }

    for (const order of [
      ['2026-09-10', '2026-09-11', '2026-09-12'],
      ['2026-09-12', '2026-09-11', '2026-09-10'],
    ]) {
      await txRepo.query('DELETE FROM transactions');
      const tenth = await booked(day('2026-09-10'));
      const twelfth = await booked(day('2026-09-12'));
      const rows = order.map(value => draft(day(value)));
      await service.flagRepeats(rows, workspaceId);
      const on = (value: string) => rows[order.indexOf(value)];
      expect(on('2026-09-10').duplicateOfId).toBe(tenth.id);
      expect(on('2026-09-12').duplicateOfId).toBe(twelfth.id);
      expect(on('2026-09-11').isDuplicate).toBeFalsy();
    }
  });

  it('leaves a hand-booked row already paired by an earlier import to that pairing', async () => {
    const receiptRow = await booked({});
    await txRepo.save(draft({ isDuplicate: true, duplicateOfId: receiptRow.id }));

    const again = draft({});
    await service.flagRepeats([again], workspaceId);

    expect(again.isDuplicate).toBeFalsy();
  });

  it('ignores rows it must not pair with: unconfirmed, crypto, flagged, elsewhere', async () => {
    await booked({ isVerified: false });
    await booked({ cryptoWalletId, cryptoAsset: 'USDT' });
    await booked({ isDuplicate: true });
    await booked({ workspaceId: otherWorkspaceId });
    const bankRow = draft({});

    expect(await service.flagRepeats([bankRow], workspaceId)).toBe(0);
    expect(bankRow.isDuplicate).toBeFalsy();
  });

  it('pairs interest split off a loan payment only with a row of that loan account', async () => {
    const loanId = (
      await dataSource.getRepository(Wallet).save({
        userId: (await dataSource.getRepository(Wallet).findOneByOrFail({ id: walletId })).userId,
        workspaceId,
        name: 'ACME Bank - Car loan',
        type: 'loan',
        currency: 'EUR',
      })
    ).id;
    const payment = await booked({
      walletId: loanId,
      transactionType: TransactionType.INCOME,
      debit: null,
      credit: 300,
      amount: 300,
    });
    const interest = await booked({ walletId: loanId, loanInterestOfId: payment.id });
    // The same price on the everyday account is a purchase, not the loan's charge.
    const elsewhere = draft({ walletId });
    const loanStatementRow = draft({ walletId: loanId });

    await service.flagRepeats([elsewhere], workspaceId);
    expect(elsewhere.isDuplicate).toBeFalsy();
    await service.flagRepeats([loanStatementRow], workspaceId);
    expect(loanStatementRow).toMatchObject({ isDuplicate: true, duplicateOfId: interest.id });
  });

  it('keeps away from a draft already flagged by its fingerprint', async () => {
    const receiptRow = await booked({});
    const fingerprinted = draft({ isDuplicate: true, duplicateOfId: randomUUID() });
    const fresh = draft({});

    await service.flagRepeats([fingerprinted, fresh], workspaceId);

    expect(fingerprinted.duplicateOfId).not.toBe(receiptRow.id);
    expect(fresh.duplicateOfId).toBe(receiptRow.id);
  });
});
