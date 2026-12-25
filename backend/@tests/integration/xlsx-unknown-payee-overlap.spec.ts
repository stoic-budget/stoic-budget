/**
 * Integration test — an XLSX re-uploaded after #1775.
 *
 * Before #1775 an XLSX "Date | Description | Amount" row was stored with the
 * payee "Unknown" and the description as its purpose. The same row read now
 * names the payee and leaves the purpose empty, so its fingerprint differs: a
 * statement overlapping the old one must still have that row flagged as a
 * look-alike of the stored one, not counted twice. A different payment of the
 * same day and amount stays apart.
 *
 * The database is a scratch database created next to DATABASE_URL and dropped
 * afterwards, so the developer's dev data is never touched.
 */
import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { Client } from 'pg';
import { DataSource, type Repository } from 'typeorm';

import { generateTransactionFingerprint } from '../../src/common/utils/fingerprint.util';
import * as entityIndex from '../../src/entities';
import {
  BankName,
  FileType,
  Statement,
  StatementStatus,
  Transaction,
  TransactionType,
  User,
  Workspace,
} from '../../src/entities';
import { flagStatementLookAlikes } from '../../src/modules/parsing/helpers/cross-statement-repeats.helper';
import { flagFingerprintDuplicates } from '../../src/modules/parsing/helpers/fingerprint-duplicates.helper';
import { CrossStatementDeduplicationService } from '../../src/modules/transactions/services/cross-statement-deduplication.service';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_xlsx_unknown_payee_${process.pid}`;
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

const ACCOUNT = 'ACT-1';
const DAY = '2026-03-02';
const AMOUNT = 40;
const STORE = 'ACME Store purchase';
const CAFE = 'Example Cafe';

describe('an XLSX row stored as "Unknown", read again with its payee (real Postgres)', () => {
  vi.setConfig({ testTimeout: 60_000 });

  let dataSource: DataSource;
  let txRepo: Repository<Transaction>;
  let statements: Repository<Statement>;
  let workspaceId: string;
  let userId: string;

  const statement = (fileName: string) =>
    statements.save(
      statements.create({
        userId,
        workspaceId,
        fileName,
        filePath: `/tmp/${randomUUID()}.xlsx`,
        fileType: FileType.XLSX,
        fileSize: 1,
        fileHash: randomUUID(),
        bankName: BankName.OTHER,
        status: StatementStatus.COMPLETED,
        accountNumber: ACCOUNT,
        currency: 'EUR',
      }),
    );

  const row = (statementId: string, counterpartyName: string, paymentPurpose: string) =>
    txRepo.create({
      workspaceId,
      statementId,
      transactionDate: DAY as unknown as Date,
      counterpartyName,
      paymentPurpose,
      currency: 'EUR',
      transactionType: TransactionType.EXPENSE,
      amount: AMOUNT,
      debit: AMOUNT,
      credit: null,
      isVerified: true,
      isDuplicate: false,
      fingerprint: generateTransactionFingerprint({
        workspaceId,
        accountNumber: ACCOUNT,
        date: DAY,
        amount: AMOUNT,
        currency: 'EUR',
        direction: 'debit',
        merchant: counterpartyName,
      }),
    });

  /** A new statement's rows, flagged and saved as the pipeline does, then the look-alike pass. */
  const upload = async (into: Statement, rows: Transaction[]) => {
    await dataSource.transaction(async manager => {
      await flagFingerprintDuplicates(manager, rows, into, () => {});
      await manager.save(Transaction, rows);
    });
    return flagStatementLookAlikes(
      new CrossStatementDeduplicationService(txRepo),
      txRepo,
      into,
      new Logger('test'),
    );
  };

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
    statements = dataSource.getRepository(Statement);

    workspaceId = (
      await dataSource.getRepository(Workspace).save({ name: 'XLSX WS', currency: 'EUR' })
    ).id;
    const users = dataSource.getRepository(User);
    userId = (
      await users.save(
        users.create({
          email: `member-${randomUUID()}@example.com`,
          passwordHash: 'x',
          name: 'Member One',
          workspaceId,
        }),
      )
    ).id;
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
    await txRepo.query('DELETE FROM statements');
  });

  it.each([
    STORE,
    // Descriptions that name nobody: the row still reads the same.
    'ATM withdrawal',
    'Monthly service fee',
    'Transfer 48213',
  ])('flags the re-read row "%s" as a copy of the stored one', async description => {
    const before = await statement('march.xlsx');
    const [stored] = await txRepo.save([row(before.id, 'Unknown', description)]);
    const after = await statement('march-april.xlsx');
    const reread = row(after.id, description, '');

    expect(await upload(after, [reread])).toBe(1);
    expect(await txRepo.findOneByOrFail({ id: reread.id, workspaceId })).toMatchObject({
      isDuplicate: true,
      duplicateOfId: stored.id,
    });
  });

  it('leaves another payment of the same day and amount apart', async () => {
    const before = await statement('march.xlsx');
    await txRepo.save([row(before.id, 'Unknown', STORE)]);
    const after = await statement('march-april.xlsx');
    const other = row(after.id, CAFE, '');

    expect(await upload(after, [other])).toBe(0);
    expect(await txRepo.findOneByOrFail({ id: other.id, workspaceId })).toMatchObject({
      isDuplicate: false,
    });
  });

  // Payees without a key ("Direct Debit", an IBAN) are no placeholders: they are compared as names.
  it.each([
    ['Direct Debit', 'Direct Debit ACME', 'ACME subscription'],
    ['Card payment', 'Card payment ACME', 'ACME Store'],
  ])('flags "%s" and "%s" with one purpose as one payment', async (first, second, purpose) => {
    const before = await statement('march.xlsx');
    const [stored] = await txRepo.save([row(before.id, first, purpose)]);
    const after = await statement('march-april.xlsx');
    const again = row(after.id, second, purpose);

    expect(await upload(after, [again])).toBe(1);
    expect(await txRepo.findOneByOrFail({ id: again.id, workspaceId })).toMatchObject({
      isDuplicate: true,
      duplicateOfId: stored.id,
    });
  });

  it('leaves payments to two IBANs with one purpose apart', async () => {
    const before = await statement('march.xlsx');
    await txRepo.save([row(before.id, 'DE00111122223333444455', 'Salary March')]);
    const after = await statement('march-april.xlsx');
    const other = row(after.id, 'FR7799887766554433228877665', 'Salary March');

    expect(await upload(after, [other])).toBe(0);
  });
});
