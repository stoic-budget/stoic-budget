/**
 * Integration test — Review names a statement in another currency than its
 * account (#675), against a real Postgres: the queue's query reads the
 * statement's currency and its account's in one join.
 */
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { DataSource, type Repository } from 'typeorm';

import * as entityIndex from '../../src/entities';
import { Transaction, User, Wallet, Workspace } from '../../src/entities';
import { documentOf, withDocument } from '../../src/modules/review-inbox/review-document';
import {
  reviewDuplicatesQuery,
  unconfirmedRowsQuery,
} from '../../src/modules/review-inbox/review-queue.queries';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_review_currency_${process.pid}`;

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

describe('Review and a statement in another currency than its account (real Postgres)', () => {
  vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

  let dataSource: DataSource;
  let txRepo: Repository<Transaction>;
  let workspaceId: string;
  let userId: string;

  /** A statement of the account, in `currency`, with one unconfirmed row. */
  const statementOf = async (walletId: string, currency: string, duplicate = false) => {
    const [statement] = await dataSource.query(
      `INSERT INTO statements
         (user_id, workspace_id, wallet_id, file_name, file_path, file_type, file_size, file_hash, bank_name, status, currency)
       VALUES ($1, $2, $3, 'example-bank.csv', '/dev/null', 'csv', 1, md5(random()::text), 'other', 'completed', $4)
       RETURNING id`,
      [userId, workspaceId, walletId, currency],
    );
    await dataSource.query(
      `INSERT INTO transactions
         (transaction_date, counterparty_name, payment_purpose, transaction_type,
          workspace_id, statement_id, amount, debit, currency, is_verified, is_duplicate)
       VALUES ('2026-06-10', 'ACME Store', 'Card payment', 'expense', $1, $2, 3, 3, $3, false, $4)`,
      [workspaceId, statement.id, currency, duplicate],
    );
    return statement.id as string;
  };

  const documentsOf = async (query: ReturnType<typeof unconfirmedRowsQuery>) =>
    (await withDocument(query).getMany()).map(row => documentOf(row, null, null));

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

    workspaceId = (await dataSource.getRepository(Workspace).save({ name: 'Review WS', currency: 'EUR' }))
      .id;
    userId = (
      await dataSource.getRepository(User).save(
        dataSource.getRepository(User).create({
          email: `review-${randomUUID()}@example.com`,
          passwordHash: 'x',
          name: 'Member One',
          workspaceId,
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

  it('names both currencies on the waiting rows and the suspected duplicates', async () => {
    const euroAccount = (
      await dataSource
        .getRepository(Wallet)
        .save({ userId, workspaceId, name: 'Everyday', currency: 'EUR' })
    ).id;
    const dollars = await statementOf(euroAccount, 'USD');
    const euros = await statementOf(euroAccount, 'EUR');
    await statementOf(euroAccount, 'USD', true);

    const waiting = await documentsOf(unconfirmedRowsQuery(txRepo, workspaceId));
    expect(waiting.find(document => document?.id === dollars)?.currencyMismatch).toEqual({
      statementCurrency: 'USD',
      accountCurrency: 'EUR',
    });
    expect(waiting.find(document => document?.id === euros)).not.toHaveProperty('currencyMismatch');

    const duplicates = await documentsOf(reviewDuplicatesQuery(txRepo, workspaceId));
    expect(duplicates).toEqual([
      expect.objectContaining({
        currencyMismatch: { statementCurrency: 'USD', accountCurrency: 'EUR' },
      }),
    ]);
  });

  it("never reads an account of another workspace, even one a statement points at", async () => {
    const elsewhere = (await dataSource.getRepository(Workspace).save({ name: 'Other WS', currency: 'GBP' })).id;
    const theirAccount = (
      await dataSource
        .getRepository(Wallet)
        .save({ userId, workspaceId: elsewhere, name: 'Theirs', currency: 'GBP' })
    ).id;
    const pointing = await statementOf(theirAccount, 'USD');

    const waiting = await documentsOf(unconfirmedRowsQuery(txRepo, workspaceId));
    const document = waiting.find(candidate => candidate?.id === pointing);
    expect(document).toBeDefined();
    expect(document).not.toHaveProperty('currencyMismatch');
  });
});
