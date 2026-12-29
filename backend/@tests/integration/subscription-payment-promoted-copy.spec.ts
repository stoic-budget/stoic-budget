/**
 * Integration test — a subscription payment whose bank row is deleted while a
 * copy of that row is left.
 *
 * Only the row that counts is booked as a subscription payment, never its copy
 * (#2063). When that row is deleted for good, its copy counts in its place, so
 * the payment moves to the copy; without that, the payment went with the row
 * and the month showed the subscription unpaid.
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
  User,
  Workspace,
} from '../../src/entities';
import { deletePromotingCopies } from '../../src/modules/transactions/helpers/promote-copies';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_sub_promoted_copy_${process.pid}`;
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

const charge = { payee: 'ACME Stream - Monthly', amount: 20, day: '2026-10-05' };

describe('a subscription payment whose row is deleted while its copy stays (real Postgres)', () => {
  vi.setConfig({ testTimeout: 60_000 });

  let dataSource: DataSource;
  let txRepo: Repository<Transaction>;
  let workspaceId: string;
  let userId: string;

  const statement = (fileName: string) =>
    dataSource.getRepository(Statement).save({
      userId,
      workspaceId,
      fileName,
      filePath: `/tmp/${randomUUID()}.ofx`,
      fileType: FileType.CSV,
      fileSize: 1,
      fileHash: randomUUID(),
      bankName: BankName.OTHER,
      status: StatementStatus.COMPLETED,
      accountNumber: 'ACT-1',
      currency: 'EUR',
    });

  const row = (statementId: string, fields: Partial<Transaction> = {}) =>
    txRepo.create({
      workspaceId,
      statementId,
      transactionDate: charge.day as unknown as Date,
      counterpartyName: charge.payee,
      paymentPurpose: 'Card payment',
      currency: 'EUR',
      transactionType: TransactionType.EXPENSE,
      amount: charge.amount,
      debit: charge.amount,
      credit: null,
      isVerified: true,
      isDuplicate: false,
      ...fields,
    });

  /** An active monthly subscription with the original row booked as its October payment. */
  const booked = async (transactionId: string) => {
    const [subscription] = await txRepo.query(
      `INSERT INTO subscriptions (workspace_id, vendor_name, amount, currency, frequency, status)
       VALUES ($1, 'ACME Stream', $2, 'EUR', 'monthly', 'active') RETURNING id`,
      [workspaceId, charge.amount],
    );
    await txRepo.query(
      `INSERT INTO subscription_charges
         (workspace_id, subscription_id, transaction_id, amount, currency, charge_date,
          expected_amount, match_status)
       VALUES ($1, $2, $3, $4, 'EUR', $5, $4, 'matched')`,
      [workspaceId, subscription.id, transactionId, charge.amount, charge.day],
    );
    return subscription.id as string;
  };

  const paymentsOf = (subscriptionId: string) =>
    txRepo.query(
      'SELECT transaction_id AS "transactionId" FROM subscription_charges WHERE subscription_id = $1',
      [subscriptionId],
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

    workspaceId = (
      await dataSource.getRepository(Workspace).save({ name: 'Subscriptions WS', currency: 'EUR' })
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
    await txRepo.query('DELETE FROM subscription_charges');
    await txRepo.query('DELETE FROM subscriptions');
    await txRepo.query('DELETE FROM transactions');
    await txRepo.query('DELETE FROM statements');
  });

  it('moves the payment to the copy that counts once the original is deleted (#2063)', async () => {
    const first = await statement('october.ofx');
    const again = await statement('october-again.ofx');
    const original = await txRepo.save(row(first.id));
    const copy = await txRepo.save(
      row(again.id, { isDuplicate: true, duplicateOfId: original.id }),
    );
    const subscriptionId = await booked(original.id);

    await deletePromotingCopies(txRepo, workspaceId, [original.id]);

    expect(await txRepo.findOneByOrFail({ id: copy.id })).toMatchObject({ isDuplicate: false });
    expect(await paymentsOf(subscriptionId)).toEqual([{ transactionId: copy.id }]);
  });

  it('leaves a payment with its row when no copy takes its place', async () => {
    const first = await statement('october.ofx');
    const original = await txRepo.save(row(first.id));
    const subscriptionId = await booked(original.id);

    await deletePromotingCopies(txRepo, workspaceId, [original.id]);

    expect(await paymentsOf(subscriptionId)).toEqual([]);
  });
});
