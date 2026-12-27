/**
 * Integration test — what the dashboard knows a workspace holds, against a real Postgres (#1754).
 *
 * The Overview shows "Upload your first statement" instead of its figures only
 * to a workspace with nothing in it. A workspace that only sends invoices and
 * records their payments, or only types rows in by hand, never uploads a
 * statement, yet has money to show. Each case is its own workspace, next to a
 * neighbour full of rows that must never answer for it.
 */
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { DataSource, type Repository } from 'typeorm';

import * as entityIndex from '../../src/entities';
import {
  BankName,
  FileType,
  Payable,
  PayableDirection,
  Statement,
  StatementStatus,
  Transaction,
  TransactionType,
  User,
  Workspace,
} from '../../src/entities';
import { dataPresence } from '../../src/modules/dashboard/data-presence';
import { recordCashPayment } from '../../src/modules/payables/payable-cash-payment';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_data_presence_${process.pid}`;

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

const PAID_ON = '2026-03-10';

describe('dashboard data presence (real Postgres)', () => {
  vi.setConfig({ testTimeout: 180_000 });

  let dataSource: DataSource;
  let statements: Repository<Statement>;
  let transactions: Repository<Transaction>;

  const workspace = async (name: string) => {
    const workspaceId = (
      await dataSource.getRepository(Workspace).save({ name, currency: 'EUR' })
    ).id;
    const userId = (
      await dataSource.getRepository(User).save(
        dataSource.getRepository(User).create({
          email: `presence-${randomUUID()}@example.com`,
          passwordHash: 'x',
          name: 'Member One',
          workspaceId,
        }),
      )
    ).id;
    return { workspaceId, userId };
  };

  const statement = (workspaceId: string, userId: string, fields: Partial<Statement> = {}) =>
    statements.save(
      statements.create({
        userId,
        workspaceId,
        fileName: 'bank.pdf',
        filePath: `/tmp/${randomUUID()}.pdf`,
        fileType: FileType.PDF,
        fileSize: 1,
        fileHash: randomUUID(),
        bankName: BankName.OTHER,
        status: StatementStatus.COMPLETED,
        currency: 'EUR',
        ...fields,
      }),
    );

  /** A row typed in by hand: no statement behind it, confirmed by whoever typed it. */
  const handRow = (workspaceId: string, fields: Partial<Transaction> = {}) =>
    transactions.save(
      transactions.create({
        workspaceId,
        statementId: null,
        transactionDate: new Date(PAID_ON),
        counterpartyName: 'Corner Bakery',
        paymentPurpose: 'Bread',
        currency: 'EUR',
        transactionType: TransactionType.EXPENSE,
        amount: 4,
        debit: 4,
        credit: null,
        isVerified: true,
        ...fields,
      }),
    );

  /** A client's invoice paid in cash, recorded the way "Mark received" records it. */
  const invoicePayment = async (workspaceId: string, amount: number) => {
    const invoice = dataSource.getRepository(Payable).create({
      workspaceId,
      direction: PayableDirection.RECEIVABLE,
      vendor: 'ACME Client Ltd',
      comment: null,
      currency: 'EUR',
      amount,
      loanWalletId: null,
    });
    return recordCashPayment(
      dataSource.manager,
      invoice,
      null,
      { paidOn: PAID_ON },
      amount,
      () => undefined,
    );
  };

  const presence = (workspaceId: string) => dataPresence(statements, transactions, workspaceId);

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
    statements = dataSource.getRepository(Statement);
    transactions = dataSource.getRepository(Transaction);

    // The neighbour has everything: a statement, its rows, rows typed by hand.
    const neighbour = await workspace('Neighbour');
    const bank = await statement(neighbour.workspaceId, neighbour.userId);
    await handRow(neighbour.workspaceId, { statementId: bank.id });
    await handRow(neighbour.workspaceId);
  });

  afterAll(async () => {
    await dataSource?.destroy();
    const admin = new Client({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  });

  it('a workspace with only invoice payments has rows, though it never uploaded a statement', async () => {
    const { workspaceId } = await workspace('Invoices only');
    for (const amount of [120, 80, 45.5]) {
      await invoicePayment(workspaceId, amount);
    }

    expect(await presence(workspaceId)).toEqual({ lastUploadDate: null, hasRows: true });
  });

  it('a workspace with only rows typed by hand has rows', async () => {
    const { workspaceId } = await workspace('By hand only');
    await handRow(workspaceId);

    expect(await presence(workspaceId)).toEqual({ lastUploadDate: null, hasRows: true });
  });

  it('a row still waiting in Review is something to show too', async () => {
    const { workspaceId } = await workspace('Waiting only');
    await handRow(workspaceId, { isVerified: false });

    expect((await presence(workspaceId)).hasRows).toBe(true);
  });

  it('an empty workspace has nothing, whatever its neighbour holds', async () => {
    const { workspaceId } = await workspace('Empty');

    expect(await presence(workspaceId)).toEqual({ lastUploadDate: null, hasRows: false });
  });

  it('a statement in the trash takes its rows with it', async () => {
    const { workspaceId, userId } = await workspace('Trashed upload');
    const trashed = await statement(workspaceId, userId, { deletedAt: new Date() });
    await handRow(workspaceId, { statementId: trashed.id });

    expect(await presence(workspaceId)).toEqual({ lastUploadDate: null, hasRows: false });
  });

  it('an uploaded statement still gives its date, before any row is read from it', async () => {
    const { workspaceId, userId } = await workspace('Just uploaded');
    const uploaded = await statement(workspaceId, userId, { status: StatementStatus.UPLOADED });

    expect(await presence(workspaceId)).toEqual({
      lastUploadDate: uploaded.createdAt.toISOString(),
      hasRows: false,
    });
  });
});
