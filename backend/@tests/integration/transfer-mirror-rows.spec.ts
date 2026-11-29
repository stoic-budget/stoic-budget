/**
 * Integration test — the row "transfer to account" books on the other account.
 *
 * Marking an ATM withdrawal as moved to the Cash account books its other leg on
 * Cash when Cash has none (a mirror row). That row exists only because of the
 * pair: when the pair is undone (unlinked, the bank row deleted, its statement
 * deleted for good) it goes too, or it stays behind as income nobody received.
 * Two requests for one row at the same moment book one mirror, not two. The
 * database keeps the mirror with its row on every path (import undo, a plain
 * DELETE), confirms it with its row, and a filed one refuses to go.
 *
 * The database is a scratch database created next to DATABASE_URL and dropped
 * afterwards, so the developer's dev data is never touched.
 */
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { DataSource, type Repository } from 'typeorm';

import * as entityIndex from '../../src/entities';
import {
  BankName,
  FileType,
  Statement,
  StatementStatus,
  Transaction,
  TransactionType,
  TransferPairRejection,
  TransferPairSource,
  User,
  Wallet,
  Workspace,
  WorkspaceMember,
  WorkspaceRole,
} from '../../src/entities';
import type { ImportBatch } from '../../src/entities/import-batch.entity';
import { removeImportBatch } from '../../src/modules/entity-imports/helpers/import-undo';
import type { ExchangeRatesService } from '../../src/modules/exchange-rates/exchange-rates.service';
import { deletePromotingCopies } from '../../src/modules/transactions/helpers/promote-copies';
import {
  recordedLinks,
  restoreDeletedTransaction,
} from '../../src/modules/transactions/helpers/transaction-undo-delete';
import { assertStatementRowsRemovable } from '../../src/modules/transactions/helpers/transfer-mirrors';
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
  let audit: Array<{ entityId: string; diff: { before: Record<string, unknown> }; meta: never }>;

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
    transferToAccount = new TransferToAccountService(txRepo, pairing);
    deletes = new TransactionDeleteService(
      txRepo,
      dataSource.getRepository(User),
      dataSource.getRepository(WorkspaceMember),
      { set: async () => undefined } as never,
      { createEvent: async (event: (typeof audit)[number]) => audit.push(event) } as never,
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
    audit = [];
    await txRepo.query('UPDATE transactions SET tax_locked = false');
    await txRepo.query('DELETE FROM transactions');
  });

  const services = (source: DataSource) => {
    const repo = source.getRepository(Transaction);
    const rejections = source.getRepository(TransferPairRejection);
    const rates = { getRateOrNull: async () => null } as unknown as ExchangeRatesService;
    return new TransferToAccountService(repo, new TransferPairingService(repo, rejections, rates));
  };

  /** The bank row moved to Cash, with the mirror booked there. */
  const movedToCash = async (fields: Partial<Transaction> = {}) => {
    const bankRow = await atmWithdrawal(fields);
    const { createdId } = await transferToAccount.transferToAccount(workspaceId, bankRow.id, cashId);
    return { bankRow, mirrorId: createdId as string };
  };

  const undo = (entry: (typeof audit)[number]) =>
    restoreDeletedTransaction(dataSource.manager, workspaceId, entry.diff.before, recordedLinks(entry.meta));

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
  it('keeps the mirror of a private row private, and its owner', async () => {
    const memberId = (
      await dataSource
        .getRepository(WorkspaceMember)
        .save({ workspaceId, userId, role: WorkspaceRole.OWNER })
    ).id;
    try {
      const { mirrorId } = await movedToCash({ isPrivate: true, ownerMemberId: memberId });

      expect(await reload(mirrorId)).toMatchObject({ isPrivate: true, ownerMemberId: memberId });
    } finally {
      await txRepo.query('DELETE FROM transactions');
      await dataSource.getRepository(WorkspaceMember).delete({ id: memberId });
    }
  });

  it('refuses to convert a table again while a mirror of its rows is on a filed return', async () => {
    const statement = await dataSource.getRepository(Statement).save(
      dataSource.getRepository(Statement).create({
        userId,
        workspaceId,
        fileName: 'acme-table.csv',
        filePath: '/tmp/acme-table.csv',
        fileType: FileType.CSV,
        fileSize: 1,
        fileHash: randomUUID(),
        bankName: BankName.OTHER,
        status: StatementStatus.COMPLETED,
        currency: 'EUR',
        totalTransactions: 1,
      }),
    );
    const { mirrorId } = await movedToCash({ statementId: statement.id });
    await txRepo.update({ id: mirrorId, workspaceId }, { taxAmount: 0, taxLocked: true });

    // What re-converting a custom table checks before it touches anything.
    await expect(
      assertStatementRowsRemovable(txRepo, workspaceId, statement.id),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('removes the mirror when an import of the bank row is undone', async () => {
    const statement = await dataSource.getRepository(Statement).save(
      dataSource.getRepository(Statement).create({
        userId,
        workspaceId,
        fileName: 'acme-bank.csv',
        filePath: '/tmp/acme-bank.csv',
        fileType: FileType.CSV,
        fileSize: 1,
        fileHash: randomUUID(),
        bankName: BankName.OTHER,
        status: StatementStatus.COMPLETED,
        currency: 'EUR',
        totalTransactions: 1,
      }),
    );
    await movedToCash({ statementId: statement.id });

    await removeImportBatch(dataSource.manager, {
      workspaceId,
      createdRefs: [{ kind: 'statement', id: statement.id }],
      updatedRefs: [],
    } as unknown as ImportBatch);

    expect(await rowsOnCash()).toHaveLength(0);
  });

  it('removes the mirror when the bank row is deleted by a plain DELETE', async () => {
    const { bankRow } = await movedToCash();

    await txRepo.delete({ id: bankRow.id, workspaceId });

    expect(await rowsOnCash()).toHaveLength(0);
  });

  it('refuses to delete the bank row while its mirror is on a filed return', async () => {
    const { bankRow, mirrorId } = await movedToCash();
    await txRepo.update({ id: mirrorId, workspaceId }, { taxAmount: 0, taxLocked: true });

    await expect(txRepo.delete({ id: bankRow.id, workspaceId })).rejects.toThrow(/filed tax return/);
    await expect(deletePromotingCopies(txRepo, workspaceId, [bankRow.id])).rejects.toMatchObject({
      status: 409,
    });

    expect(await rowsOnCash()).toHaveLength(1);
    expect((await reload(bankRow.id)).transferPairId).not.toBeNull();
  });

  it('confirms the mirror when the bank row is confirmed', async () => {
    const { bankRow, mirrorId } = await movedToCash({ isVerified: false });

    // What approving in Review does to the row: an update, or a save of the entity.
    await txRepo.update({ id: bankRow.id, workspaceId }, { isVerified: true });
    expect((await reload(mirrorId)).isVerified).toBe(true);
    await txRepo.save({ ...(await reload(bankRow.id)), isVerified: false });
    expect((await reload(mirrorId)).isVerified).toBe(false);
  });

  it('brings the bank row and its mirror back with one undo', async () => {
    const { bankRow, mirrorId } = await movedToCash();
    await deletes.remove([bankRow.id], workspaceId, userId);

    expect(audit.map(entry => entry.entityId)).toEqual([bankRow.id]);
    await undo(audit[0]);

    const back = await reload(bankRow.id);
    expect(back.transferPairId).not.toBeNull();
    expect(await reload(mirrorId)).toMatchObject({
      transferPairId: back.transferPairId,
      transferPairSource: TransferPairSource.MIRROR,
    });
  });

  it('refuses to undo the delete of a mirror whose bank row is gone', async () => {
    const { bankRow, mirrorId } = await movedToCash();
    await deletes.remove([mirrorId], workspaceId, userId);
    await deletes.remove([bankRow.id], workspaceId, userId);

    await expect(undo(audit[0])).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'TRANSACTION_CHANGE_NOT_UNDOABLE' }),
    });
    expect(await rowsOnCash()).toHaveLength(0);
  });

  it('answers crossing requests without a 500: at most one pair, no stray mirror', async () => {
    const checkingOut = await atmWithdrawal();
    const cashIn = await atmWithdrawal({
      walletId: cashId,
      transactionType: TransactionType.INCOME,
      debit: null,
      credit: withdrawal,
    });

    for (let round = 0; round < 5; round++) {
      const results = await Promise.allSettled([
        transferToAccount.transferToAccount(workspaceId, checkingOut.id, cashId),
        transferToAccount.transferToAccount(workspaceId, cashIn.id, checkingId),
      ]);
      for (const result of results) {
        if (result.status === 'rejected') {
          expect(result.reason).toMatchObject({ status: 409 });
        }
      }
      const pairs = new Set(
        (await txRepo.find({ where: { workspaceId } })).map(row => row.transferPairId),
      );
      expect(pairs.size).toBe(1);
      expect(await txRepo.count({ where: { workspaceId } })).toBe(2);
      await txRepo.update({ workspaceId }, { transferPairId: null, transferPairSource: null });
    }
  });

  it('needs one connection per request, so a small pool does not hang', async () => {
    const small = new DataSource({
      type: 'postgres',
      url: scratchUrl(SCRATCH_DB),
      entities: ENTITIES,
      synchronize: false,
      logging: false,
      poolSize: 2,
    });
    await small.initialize();
    try {
      const service = services(small);
      const rows = [await atmWithdrawal(), await atmWithdrawal()];
      const settled = await Promise.race([
        Promise.all(rows.map(row => service.transferToAccount(workspaceId, row.id, cashId))),
        new Promise<'hung'>(resolve => setTimeout(() => resolve('hung'), 10_000)),
      ]);
      expect(settled).not.toBe('hung');
    } finally {
      await small.destroy();
    }
  });
});
