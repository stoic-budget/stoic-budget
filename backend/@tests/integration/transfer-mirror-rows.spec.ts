/**
 * Integration test — the row "transfer to account" books on the other account.
 *
 * Marking an ATM withdrawal as moved to the Cash account books its other leg on
 * Cash when Cash has none (a mirror row). That row exists only because of the
 * pair: when the pair is undone (unlinked, the bank row deleted, its statement
 * deleted for good) it goes too, or it stays behind as income nobody received.
 * Two requests for one row at the same moment book one mirror, not two.
 *
 * The database is a scratch database created next to DATABASE_URL and dropped
 * afterwards, so the developer's dev data is never touched.
 */
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { DataSource, type Repository } from 'typeorm';

import * as entityIndex from '../../src/entities';
import {
  Transaction,
  TransactionType,
  TransferPairRejection,
  TransferPairSource,
  User,
  Wallet,
  Workspace,
  WorkspaceMember,
} from '../../src/entities';
import type { ExchangeRatesService } from '../../src/modules/exchange-rates/exchange-rates.service';
import { deletePromotingCopies } from '../../src/modules/transactions/helpers/promote-copies';
import { TransactionDeleteService } from '../../src/modules/transactions/services/transaction-delete.service';
import { TransferPairingService } from '../../src/modules/transactions/services/transfer-pairing.service';
import { TransferToAccountService } from '../../src/modules/transactions/services/transfer-to-account.service';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_transfer_mirrors_${process.pid}`;
const HOOK_TIMEOUT = 180_000;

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

describe('the other leg booked by "transfer to account" (real Postgres)', () => {
  vi.setConfig({ testTimeout: 60_000 });

  let dataSource: DataSource;
  let txRepo: Repository<Transaction>;
  let pairing: TransferPairingService;
  let transferToAccount: TransferToAccountService;
  let deletes: TransactionDeleteService;
  let workspaceId: string;
  let userId: string;
  let checkingId: string;
  let cashId: string;

  const withdrawal = 200;

  /** An ATM withdrawal on checking, as a bank row arrives. */
  const atmWithdrawal = (fields: Partial<Transaction> = {}) =>
    txRepo.save(
      txRepo.create({
        workspaceId,
        walletId: checkingId,
        transactionDate: new Date('2026-09-10'),
        counterpartyName: 'ACME Bank ATM',
        paymentPurpose: 'Cash withdrawal',
        currency: 'EUR',
        transactionType: TransactionType.EXPENSE,
        amount: withdrawal,
        debit: withdrawal,
        credit: null,
        isVerified: true,
        ...fields,
      }),
    );

  const rowsOnCash = () => txRepo.find({ where: { workspaceId, walletId: cashId } });
  const reload = (id: string) => txRepo.findOneByOrFail({ id, workspaceId });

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
    const rejections = dataSource.getRepository(TransferPairRejection);
    const rates = { getRateOrNull: async () => null } as unknown as ExchangeRatesService;
    pairing = new TransferPairingService(txRepo, rejections, rates);
    transferToAccount = new TransferToAccountService(txRepo, rejections, pairing);
    deletes = new TransactionDeleteService(
      txRepo,
      dataSource.getRepository(User),
      dataSource.getRepository(WorkspaceMember),
      { set: async () => undefined } as never,
      { createEvent: async () => undefined } as never,
    );

    workspaceId = (
      await dataSource.getRepository(Workspace).save({ name: 'Mirror WS', currency: 'EUR' })
    ).id;
    userId = (
      await dataSource.getRepository(User).save(
        dataSource.getRepository(User).create({
          email: `member-${randomUUID()}@example.com`,
          passwordHash: 'x',
          name: 'Member One',
          workspaceId,
        }),
      )
    ).id;
    const wallets = dataSource.getRepository(Wallet);
    checkingId = (await wallets.save({ userId, workspaceId, name: 'Checking', currency: 'EUR' }))
      .id;
    cashId = (await wallets.save({ userId, workspaceId, name: 'Cash', currency: 'EUR' })).id;
  }, HOOK_TIMEOUT);

  afterAll(async () => {
    await dataSource?.destroy();
    const admin = new Client({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  }, HOOK_TIMEOUT);

  beforeEach(async () => {
    await txRepo.query('DELETE FROM transactions');
  });

  it('books the other leg on Cash, marked as a mirror, confirmed like its source', async () => {
    const bankRow = await atmWithdrawal({ isVerified: false });

    const { createdId } = await transferToAccount.transferToAccount(workspaceId, bankRow.id, cashId);

    const mirror = await reload(createdId as string);
    expect(mirror).toMatchObject({
      walletId: cashId,
      transactionType: TransactionType.INCOME,
      transferPairId: (await reload(bankRow.id)).transferPairId,
      transferPairSource: TransferPairSource.MIRROR,
      // Still waiting in Review like the bank row, not counted before it.
      isVerified: false,
    });
  });

  it('removes the mirror when the pair is unlinked', async () => {
    const bankRow = await atmWithdrawal();
    await transferToAccount.transferToAccount(workspaceId, bankRow.id, cashId);

    await pairing.unlink(workspaceId, bankRow.id);

    expect(await rowsOnCash()).toHaveLength(0);
    expect(await reload(bankRow.id)).toMatchObject({
      transferPairId: null,
      transactionType: TransactionType.EXPENSE,
    });
  });

  it('keeps both rows when a pair with a real row on Cash is unlinked', async () => {
    const bankRow = await atmWithdrawal();
    const cashIn = await atmWithdrawal({
      walletId: cashId,
      transactionType: TransactionType.INCOME,
      debit: null,
      credit: withdrawal,
    });
    const { createdId } = await transferToAccount.transferToAccount(workspaceId, bankRow.id, cashId);
    expect(createdId).toBeNull();

    await pairing.unlink(workspaceId, bankRow.id);

    expect((await rowsOnCash()).map(row => row.id)).toEqual([cashIn.id]);
  });

  it('removes the mirror when the bank row is deleted', async () => {
    const bankRow = await atmWithdrawal();
    await transferToAccount.transferToAccount(workspaceId, bankRow.id, cashId);

    const removed = await deletes.remove([bankRow.id], workspaceId, userId);

    expect(removed).toBe(2);
    expect(await rowsOnCash()).toHaveLength(0);
  });

  it('removes the mirror when the bank row goes with its statement', async () => {
    const bankRow = await atmWithdrawal();
    await transferToAccount.transferToAccount(workspaceId, bankRow.id, cashId);

    // What deleting a statement for good runs on its rows.
    await deletePromotingCopies(txRepo, workspaceId, [bankRow.id]);

    expect(await rowsOnCash()).toHaveLength(0);
  });

  it('books one mirror when two requests for the same row overlap', async () => {
    const bankRow = await atmWithdrawal();

    const results = await Promise.allSettled([
      transferToAccount.transferToAccount(workspaceId, bankRow.id, cashId),
      transferToAccount.transferToAccount(workspaceId, bankRow.id, cashId),
    ]);

    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.find(result => result.status === 'rejected')).toMatchObject({
      reason: { response: expect.objectContaining({ code: 'TRANSACTION_LEG_TRANSFERRED' }) },
    });
    expect(await rowsOnCash()).toHaveLength(1);
  });
});
