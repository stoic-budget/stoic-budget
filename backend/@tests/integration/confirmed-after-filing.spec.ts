/**
 * Integration test — rows confirmed after their period's VAT return was filed (#669).
 *
 * Such a row is in neither the filed snapshot nor the next period's return, so
 * the filed return lists it. The database stamps `verified_at` itself on every
 * path that confirms a row (a trigger), and clears it when a row goes back to
 * unconfirmed; rows confirmed before the column existed keep NULL and count as
 * confirmed before any filing.
 *
 * The database is a scratch database created next to DATABASE_URL and dropped
 * afterwards, so the developer's dev data is never touched.
 */
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Client } from 'pg';
import { DataSource, type Repository } from 'typeorm';

import * as entityIndex from '../../src/entities';
import {
  BankName,
  FileType,
  Statement,
  StatementStatus,
  TaxReturn,
  TaxReturnStatus,
  Transaction,
  TransactionType,
  User,
  Workspace,
  WorkspaceMember,
  WorkspaceVersion,
} from '../../src/entities';
import { BackupArchiveService } from '../../src/modules/backups/backup-archive.service';
import { BackupDataService } from '../../src/modules/backups/backup-data.service';
import { BackupKeyService } from '../../src/modules/backups/backup-key.service';
import { BackupRestoreService } from '../../src/modules/backups/backup-restore.service';
import { TaxReturnsService } from '../../src/modules/tax/tax-returns.service';
import { VersionSnapshotService } from '../../src/modules/versions/version-snapshot.service';
import { VersionsService } from '../../src/modules/versions/versions.service';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_confirmed_after_filing_${process.pid}`;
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

describe('rows confirmed after their return was filed (real Postgres)', () => {
  vi.setConfig({ testTimeout: 60_000 });

  let dataSource: DataSource;
  let txRepo: Repository<Transaction>;
  let returns: TaxReturnsService;
  let workspaceId: string;
  let otherWorkspaceId: string;
  let jurisdictionId: string;

  const filedAt = new Date(Date.now() - 60 * 60 * 1000);
  const beforeFiling = new Date(filedAt.getTime() - 24 * 60 * 60 * 1000);

  /** A Q1 sale of 119.00 with 19.00 VAT, as the issue's statement has them. */
  const sale = (fields: Partial<Transaction> = {}) =>
    txRepo.save(
      txRepo.create({
        workspaceId,
        transactionDate: new Date('2026-02-10T00:00:00'),
        counterpartyName: 'ACME Store',
        paymentPurpose: 'Wireless Buds',
        currency: 'EUR',
        transactionType: TransactionType.INCOME,
        amount: 119,
        credit: 119,
        debit: null,
        taxAmount: 19,
        isVerified: false,
        ...fields,
      }),
    );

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
    // Reading a filed return touches the two repositories and the rates: no
    // dollar rate exists, every other currency converts.
    const rates = { getRateOrNull: async (from: string) => (from === 'USD' ? null : 1) };
    returns = new TaxReturnsService(
      dataSource.getRepository(TaxReturn),
      txRepo,
      ...([{}, rates, {}, {}, {}] as never[]),
    );
    const workspaces = dataSource.getRepository(Workspace);
    workspaceId = (await workspaces.save({ name: 'Filing WS', currency: 'EUR' })).id;
    otherWorkspaceId = (await workspaces.save({ name: 'Other WS', currency: 'EUR' })).id;
    const [jurisdiction] = await dataSource.query('SELECT id FROM tax_jurisdictions LIMIT 1');
    jurisdictionId = jurisdiction.id;
  }, HOOK_TIMEOUT);

  afterAll(async () => {
    await dataSource?.destroy();
    const admin = new Client({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  }, HOOK_TIMEOUT);

  beforeEach(async () => {
    await dataSource.query('DELETE FROM tax_returns');
    await txRepo.query('DELETE FROM transactions');
    await dataSource.query('DELETE FROM statements');
  });

  it('stamps the time a row is confirmed, and clears it when the row goes back', async () => {
    const waiting = await sale();
    expect((await reload(waiting.id)).verifiedAt).toBeNull();

    await txRepo.update({ id: waiting.id, workspaceId }, { isVerified: true });
    const confirmed = (await reload(waiting.id)).verifiedAt;
    expect(confirmed).toBeInstanceOf(Date);

    // Editing anything else, or confirming again, keeps the first time.
    await txRepo.update({ id: waiting.id, workspaceId }, { comments: 'checked', isVerified: true });
    expect((await reload(waiting.id)).verifiedAt).toEqual(confirmed);

    await txRepo.update({ id: waiting.id, workspaceId }, { isVerified: false });
    expect((await reload(waiting.id)).verifiedAt).toBeNull();

    // Born confirmed (an import, bank sync): stamped on insert; a given time is kept.
    expect((await reload((await sale({ isVerified: true })).id)).verifiedAt).toBeInstanceOf(Date);
    const restored = await sale({ isVerified: true, verifiedAt: beforeFiling });
    expect((await reload(restored.id)).verifiedAt).toEqual(beforeFiling);
  });

  it('keeps the stamp when an entity loaded before it is saved again', async () => {
    const row = await sale();
    row.isVerified = true;
    await txRepo.save(row);
    const stamped = (await reload(row.id)).verifiedAt;
    expect(stamped).toBeInstanceOf(Date);

    // The entity in memory still holds NULL: saving it again must not wipe the time.
    row.comments = 'checked';
    await txRepo.save(row);
    expect((await reload(row.id)).verifiedAt).toEqual(stamped);

    // A stale copy from an earlier confirmation must not back-date it either.
    const stale = await reload(row.id);
    await txRepo.update({ id: row.id, workspaceId }, { isVerified: false });
    await txRepo.update({ id: row.id, workspaceId }, { isVerified: true });
    const fresh = (await reload(row.id)).verifiedAt;
    stale.comments = 'stale edit';
    await txRepo.save(stale);
    expect((await reload(row.id)).verifiedAt).toEqual(fresh);
  });

  it('stamps the moment of the confirm, not the start of a long transaction', async () => {
    const row = await sale();
    const runner = dataSource.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      // The transaction has begun (now() is fixed here) before the return is filed.
      await runner.query('SELECT now()');
      await new Promise(resolve => setTimeout(resolve, 50));
      const filing = new Date();
      await new Promise(resolve => setTimeout(resolve, 50));
      await runner.query('UPDATE transactions SET is_verified = true WHERE id = $1', [row.id]);
      await runner.commitTransaction();
      expect((await reload(row.id)).verifiedAt?.getTime()).toBeGreaterThan(filing.getTime());
    } finally {
      await runner.release();
    }
  });

  /** As if the row had been written (and confirmed, if it is) before the filing. */
  const writtenBeforeFiling = (id: string) =>
    txRepo.query(
      'ALTER TABLE transactions DISABLE TRIGGER transactions_stamp_verified_at;' +
        `UPDATE transactions SET created_at = '${beforeFiling.toISOString()}',` +
        ` updated_at = '${beforeFiling.toISOString()}',` +
        ` verified_at = CASE WHEN verified_at IS NOT NULL THEN '${beforeFiling.toISOString()}'::timestamptz END` +
        ` WHERE id = '${id}';` +
        'ALTER TABLE transactions ENABLE TRIGGER transactions_stamp_verified_at',
    );

  const fileQ1 = (snapshotRows: Transaction[]) =>
    dataSource.getRepository(TaxReturn).save({
      workspaceId,
      jurisdictionId,
      periodStart: '2026-01-01',
      periodEnd: '2026-03-31',
      status: TaxReturnStatus.FILED,
      outputTax: 38,
      inputTax: 0,
      netPayable: 38,
      currency: 'EUR',
      filedAt,
      snapshot: snapshotRows.map(row => ({
        transactionId: row.id,
        date: '2026-02-10',
        counterparty: 'ACME Store',
        direction: 'output' as const,
        currency: 'EUR',
        taxAmount: 19,
        netAmount: 100,
        exchangeRate: 1,
        taxAmountConverted: 19,
      })),
    });

  const notInReturn = async () => {
    const record = await returns.getForPeriod(workspaceId, '2026-01-01', '2026-03-31');
    // The filed figures stay what was sent.
    expect(Number(record.outputTax)).toBe(38);
    return (
      record as {
        notInFiledReturn?: Array<{
          transactionId: string;
          reason: string;
          taxAmount: number;
          confirmedAt: Date | null;
        }>;
      }
    ).notInFiledReturn;
  };

  it('lists the rows of a filed period confirmed or added after filing', async () => {
    // Two rows approved before filing, in the snapshot (the issue's steps 1-3).
    const filedRows = [
      await sale({ isVerified: true, verifiedAt: beforeFiling }),
      await sale({ isVerified: true, verifiedAt: beforeFiling }),
    ];
    const approvedLater = await sale({ counterpartyName: 'ACME Store - Late' });
    const backToReview = await sale();
    const zeroTax = await sale({ taxAmount: 0 });
    const nextQuarter = await sale({ transactionDate: new Date('2026-04-10T00:00:00') });
    // Confirmed by plain SQL, which leaves updated_at alone: the confirm time still counts.
    const confirmedBySql = await sale();
    const otherWorkspace = await sale({ workspaceId: otherWorkspaceId });
    for (const row of [
      ...filedRows,
      approvedLater,
      backToReview,
      zeroTax,
      nextQuarter,
      confirmedBySql,
    ]) {
      await writtenBeforeFiling(row.id);
    }
    await fileQ1(filedRows);

    // Step 4: the rest is approved after filing; other rows reach Q1 other ways.
    for (const row of [approvedLater, backToReview, zeroTax, nextQuarter]) {
      await txRepo.update({ id: row.id, workspaceId }, { isVerified: true });
    }
    await txRepo.update({ id: otherWorkspace.id, workspaceId: otherWorkspaceId }, { isVerified: true });
    await txRepo.update({ id: backToReview.id, workspaceId }, { isVerified: false });
    await txRepo.query('UPDATE transactions SET is_verified = true WHERE id = $1', [
      confirmedBySql.id,
    ]);
    const addedLater = await sale({ isVerified: true, counterpartyName: 'ACME Store - Added' });
    // Reverse charge: nothing charged, the return reports the notional figure.
    const reverseCharge = await sale({
      isVerified: true,
      transactionType: TransactionType.EXPENSE,
      debit: 119,
      credit: null,
      taxAmount: 0,
      taxReverseCharge: true,
      taxNotionalAmount: 22.61,
    });

    const late = await notInReturn();

    expect(late?.map(row => row.transactionId).sort()).toEqual(
      [approvedLater, addedLater, confirmedBySql, reverseCharge]
        .map(row => row.id)
        .sort(),
    );
    const byId = new Map(late?.map(row => [row.transactionId, row]));
    expect(byId.get(approvedLater.id)).toMatchObject({
      date: '2026-02-10',
      taxAmount: 19,
      currency: 'EUR',
      reason: 'confirmed_late',
      confirmedAt: expect.any(Date),
    });
    expect(byId.get(reverseCharge.id)?.taxAmount).toBe(22.61);
  });

  it('lists rows moved into the period, taxed or brought back after filing, not rows only edited', async () => {
    const users = dataSource.getRepository(User);
    const member = await users.save(
      users.create({
        email: `member-${randomUUID()}@example.com`,
        passwordHash: 'x',
        name: 'Member One',
        workspaceId,
      }),
    );
    const statements = dataSource.getRepository(Statement);
    const trashed = await statements.save(
      statements.create({
        userId: member.id,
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
        deletedAt: beforeFiling,
      }),
    );
    const filed = await sale({ isVerified: true });
    const movedIn = await sale({ isVerified: true, transactionDate: new Date('2026-04-10T00:00:00') });
    const taxedLater = await sale({ isVerified: true, taxAmount: null });
    const heldByBank = await sale({ isVerified: true, isPending: true });
    const inTrash = await sale({ isVerified: true, statementId: trashed.id });
    // Left out by the rules of the time, then only commented on.
    const onlyEdited = await sale({ isVerified: true });
    for (const row of [filed, movedIn, taxedLater, heldByBank, inTrash, onlyEdited]) {
      await writtenBeforeFiling(row.id);
    }
    await fileQ1([filed]);

    await txRepo.update({ id: movedIn.id, workspaceId }, { transactionDate: new Date('2026-03-15T00:00:00') });
    await txRepo.update({ id: taxedLater.id, workspaceId }, { taxAmount: 19 });
    await txRepo.update({ id: heldByBank.id, workspaceId }, { isPending: false });
    await statements.update({ id: trashed.id, workspaceId }, { deletedAt: null });
    await txRepo.update({ id: onlyEdited.id, workspaceId }, { comments: 'checked' });
    // A stale entity saved again keeps the time.
    const stale = await reload(movedIn.id);
    const stamped = stale.returnChangedAt;
    stale.comments = 'stale';
    await txRepo.save(stale);
    expect((await reload(movedIn.id)).returnChangedAt).toEqual(stamped);

    const late = await notInReturn();

    expect(late?.map(row => row.transactionId).sort()).toEqual(
      [movedIn, taxedLater, heldByBank, inTrash].map(row => row.id).sort(),
    );
    expect(new Set(late?.map(row => row.reason))).toEqual(new Set(['changed_late']));
  });

  it('keeps a statement-restore stamp when a stale entity with an earlier time is saved', async () => {
    const users = dataSource.getRepository(User);
    const member = await users.save(
      users.create({
        email: `member-${randomUUID()}@example.com`,
        passwordHash: 'x',
        name: 'Member One',
        workspaceId,
      }),
    );
    const statements = dataSource.getRepository(Statement);
    const statement = await statements.save(
      statements.create({
        userId: member.id,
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
    const row = await sale({ isVerified: true, statementId: statement.id });
    // A first change stamps the row; an entity read now holds that earlier time.
    await txRepo.update({ id: row.id, workspaceId }, { transactionDate: new Date('2026-02-11T00:00:00') });
    const stale = await reload(row.id);
    expect(stale.returnChangedAt).toBeInstanceOf(Date);

    await statements.update({ id: statement.id, workspaceId }, { deletedAt: new Date() });
    await statements.update({ id: statement.id, workspaceId }, { deletedAt: null });
    const restored = (await reload(row.id)).returnChangedAt;
    expect(restored?.getTime()).toBeGreaterThan(stale.returnChangedAt?.getTime() ?? 0);

    // The stale entity writes its earlier time back with an unrelated edit.
    stale.comments = 'stale edit';
    await txRepo.save(stale);
    expect((await reload(row.id)).returnChangedAt).toEqual(restored);
  });

  it('leaves out a filed row confirmed again after filing, and rows only edited since', async () => {
    const filed = await sale({ isVerified: true, verifiedAt: beforeFiling });
    // Confirmed before #669 (no time) and left out by the rules of the time.
    const leftOutThen = await sale({ isVerified: true });
    const touchedSince = await sale({ isVerified: true });
    await txRepo.query(
      'ALTER TABLE transactions DISABLE TRIGGER transactions_stamp_verified_at;' +
        `UPDATE transactions SET verified_at = NULL WHERE id IN ('${leftOutThen.id}', '${touchedSince.id}');` +
        'ALTER TABLE transactions ENABLE TRIGGER transactions_stamp_verified_at',
    );
    for (const row of [filed, leftOutThen, touchedSince]) {
      await writtenBeforeFiling(row.id);
    }
    await fileQ1([filed]);

    await txRepo.update({ id: filed.id, workspaceId }, { isVerified: false });
    await txRepo.update({ id: filed.id, workspaceId }, { isVerified: true });
    await txRepo.update({ id: touchedSince.id, workspaceId }, { comments: 'moved to Q1' });

    // An edit that does not touch the confirmation is no reason to list a row.
    expect(await notInReturn()).toEqual([]);
  });

  it('always lists a row left out for a missing exchange rate, whatever edits follow', async () => {
    const filed = await sale({ isVerified: true });
    // A dollar sale with no rate for its day: the return left it out.
    const noRate = await sale({ isVerified: true, currency: 'USD' });
    for (const row of [filed, noRate]) {
      await writtenBeforeFiling(row.id);
    }
    await fileQ1([filed]);

    const expected = [
      expect.objectContaining({ transactionId: noRate.id, reason: 'no_rate', currency: 'USD' }),
    ];
    expect(await notInReturn()).toEqual(expected);

    // An unrelated edit changes nothing, on either row.
    for (const row of [filed, noRate]) {
      await txRepo.update({ id: row.id, workspaceId }, { comments: 'checked' });
    }
    expect(await notInReturn()).toEqual(expected);
  });

  it('keeps "confirmed before #669" through a restore: an opened version flags nothing new', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'confirmed-after-filing-'));
    process.env.VERSIONS_ROOT = root;
    try {
      const users = dataSource.getRepository(User);
      const owner = await users.save(
        users.create({
          email: `member-${randomUUID()}@example.com`,
          passwordHash: 'x',
          name: 'Member One',
          workspaceId,
        }),
      );
      await dataSource.query('UPDATE workspaces SET owner_id = $1 WHERE id = $2', [
        owner.id,
        workspaceId,
      ]);
      const keys = new BackupKeyService('test-master-key');
      const snapshots = new VersionSnapshotService(
        dataSource,
        dataSource.getRepository(WorkspaceVersion),
        new BackupDataService(dataSource, {} as never),
        keys,
      );
      const versions = new VersionsService(
        dataSource.getRepository(WorkspaceVersion),
        dataSource.getRepository(Workspace),
        users,
        dataSource.getRepository(WorkspaceMember),
        snapshots,
        new BackupRestoreService(
          dataSource,
          dataSource.getRepository(Workspace),
          dataSource.getRepository(WorkspaceMember),
          new BackupArchiveService(),
        ),
        keys,
      );

      const filed = await sale({ isVerified: true, verifiedAt: beforeFiling });
      // Confirmed before #669 and left out of the return by the rules of the time.
      const legacy = await sale({ isVerified: true });
      await txRepo.query(
        'ALTER TABLE transactions DISABLE TRIGGER transactions_stamp_verified_at;' +
          `UPDATE transactions SET verified_at = NULL WHERE id = '${legacy.id}';` +
          'ALTER TABLE transactions ENABLE TRIGGER transactions_stamp_verified_at',
      );
      for (const row of [filed, legacy]) {
        await writtenBeforeFiling(row.id);
      }
      await fileQ1([filed]);
      expect(await notInReturn()).toEqual([]);

      const version = await versions.takeNow(workspaceId, owner.id);
      const opened = await versions.open(version.id, owner.id);

      const copies = await txRepo.find({ where: { workspaceId: opened.id } });
      expect(copies.map(row => row.verifiedAt?.getTime() ?? null).sort()).toEqual(
        [beforeFiling.getTime(), null].sort(),
      );
      const record = await returns.getForPeriod(opened.id, '2026-01-01', '2026-03-31');
      expect((record as { notInFiledReturn?: unknown[] }).notInFiledReturn).toEqual([]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
