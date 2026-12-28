/**
 * Integration test — whether a workspace has anything for the dashboard to show, against a real Postgres (#1754).
 *
 * The Overview shows "Upload your first statement" instead of its figures only
 * to a workspace with nothing in it. A workspace that only sends invoices, keeps
 * an account with its opening balance, owes a bill, holds shares or gold,
 * types a value on the balance sheet or saves towards a goal never uploads a
 * statement, yet has money to show. Each case is its own workspace,
 * next to a neighbour full of data that must never answer for it.
 */
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { DataSource, type Repository } from 'typeorm';

import * as entityIndex from '../../src/entities';
import {
  BalanceAccount,
  BalanceAccountSubType,
  BalanceAccountType,
  BalanceSnapshot,
  BankName,
  Budget,
  BudgetPeriodType,
  Category,
  CategoryType,
  CryptoWallet,
  FileType,
  Goal,
  InvestmentAssetClass,
  InvestmentHolding,
  InvestmentMetal,
  MetalWeightUnit,
  Payable,
  PayableDirection,
  PayableStatus,
  Receipt,
  ReceiptSource,
  ReceiptStatus,
  Statement,
  StatementStatus,
  Subscription,
  SubscriptionFrequency,
  SubscriptionStatus,
  Transaction,
  TransactionType,
  User,
  Wallet,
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

  interface Ws {
    workspaceId: string;
    userId: string;
  }

  const workspace = async (name: string): Promise<Ws> => {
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

  const statement = ({ workspaceId, userId }: Ws, fields: Partial<Statement> = {}) =>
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

  /**
   * A row with no statement behind it, the way a cash payment, an approved
   * receipt or a goal purchase books one (hand entry makes a statement of its own).
   */
  const rowWithoutStatement = ({ workspaceId }: Ws, fields: Partial<Transaction> = {}) =>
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

  const bill = ({ workspaceId, userId }: Ws, fields: Partial<Payable> = {}) =>
    dataSource.getRepository(Payable).save(
      dataSource.getRepository(Payable).create({
        workspaceId,
        createdById: userId,
        vendor: 'ACME Client Ltd',
        amount: 700,
        currency: 'EUR',
        direction: PayableDirection.PAYABLE,
        status: PayableStatus.TO_PAY,
        ...fields,
      }),
    );

  /** A client's invoice paid in cash, recorded the way "Mark received" records it. */
  const invoicePayment = async ({ workspaceId }: Ws, amount: number) => {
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

  const account = ({ workspaceId, userId }: Ws, fields: Partial<Wallet> = {}) =>
    dataSource.getRepository(Wallet).save({
      workspaceId,
      userId,
      name: 'Checking',
      type: 'checking',
      currency: 'EUR',
      initialBalance: 1000,
      ...fields,
    } as Partial<Wallet>);

  const subscription = ({ workspaceId }: Ws, status: SubscriptionStatus) =>
    dataSource.getRepository(Subscription).save({
      workspaceId,
      vendorName: `ACME Stream (${status})`,
      amount: 9,
      currency: 'EUR',
      frequency: SubscriptionFrequency.MONTHLY,
      status,
    });

  const receipt = ({ workspaceId, userId }: Ws, status: ReceiptStatus) =>
    dataSource.getRepository(Receipt).save(
      dataSource.getRepository(Receipt).create({
        userId,
        workspaceId,
        source: ReceiptSource.IMAP,
        subject: 'Receipt',
        sender: 'shop@example.com',
        receivedAt: new Date(PAID_ON),
        status,
        parsedData: { amount: 12, currency: 'EUR' },
      }),
    );

  /** An investment account, as one is seeded empty for every workspace. */
  const balanceAccount = ({ workspaceId }: Ws) =>
    dataSource.getRepository(BalanceAccount).save(
      dataSource.getRepository(BalanceAccount).create({
        workspaceId,
        code: `ASSET_TEST_${randomUUID().slice(0, 8)}`,
        name: 'Brokerage',
        accountType: BalanceAccountType.ASSET,
        subType: BalanceAccountSubType.NON_CURRENT_ASSET,
      }),
    );

  const holding = async (ws: Ws, fields: Partial<InvestmentHolding>) =>
    dataSource.getRepository(InvestmentHolding).save(
      dataSource.getRepository(InvestmentHolding).create({
        workspaceId: ws.workspaceId,
        accountId: (await balanceAccount(ws)).id,
        quantity: 10,
        price: 100,
        priceCurrency: 'EUR',
        ...fields,
      }),
    );

  /** A value entered by hand on a balance sheet line, as of a day. */
  const typedValue = (
    { workspaceId }: Ws,
    accountId: string,
    amount: number,
    snapshotDate = PAID_ON,
  ) =>
    dataSource
      .getRepository(BalanceSnapshot)
      .save({ workspaceId, accountId, snapshotDate, amount, currency: 'EUR' });

  /** Each thing a person may create first, with nothing else in the workspace. */
  const createdFirst: Record<string, (ws: Ws) => Promise<unknown>> = {
    'invoices marked received in cash (rows without a statement)': async ws => {
      for (const amount of [120, 80, 45.5]) {
        await invoicePayment(ws, amount);
      }
    },
    'invoices marked received with "Just mark it" (no row at all)': ws =>
      bill(ws, {
        direction: PayableDirection.RECEIVABLE,
        status: PayableStatus.PAID,
        paidAmount: 700,
      }),
    'an account with only its opening balance': ws => account(ws),
    'an open bill': ws => bill(ws),
    'a row still waiting in Review': ws => rowWithoutStatement(ws, { isVerified: false }),
    'a goal': ws =>
      dataSource
        .getRepository(Goal)
        .save({ workspaceId: ws.workspaceId, name: 'Bicycle', targetAmount: 500, currency: 'EUR' }),
    'a budget': async ws => {
      const category = await dataSource.getRepository(Category).save({
        workspaceId: ws.workspaceId,
        userId: ws.userId,
        name: 'Groceries',
        type: CategoryType.EXPENSE,
      });
      return dataSource.getRepository(Budget).save({
        workspaceId: ws.workspaceId,
        name: 'Food',
        categoryId: category.id,
        limitAmount: 300,
        currency: 'EUR',
        periodType: BudgetPeriodType.MONTHLY,
        currentPeriodStart: new Date(PAID_ON),
      } as Partial<Budget>);
    },
    'a crypto wallet': ws =>
      dataSource
        .getRepository(CryptoWallet)
        .save({ workspaceId: ws.workspaceId, address: '0xabc', label: 'Ledger' }),
    'a receipt waiting in Review': ws => receipt(ws, ReceiptStatus.PARSED),
    'a subscription': ws => subscription(ws, SubscriptionStatus.ACTIVE),
    'a paused subscription': ws => subscription(ws, SubscriptionStatus.PAUSED),
    'a value typed on the balance sheet': async ws =>
      typedValue(ws, (await balanceAccount(ws)).id, 300_000),
    'shares in an investment account': ws =>
      holding(ws, { name: 'ACME Corp', assetClass: InvestmentAssetClass.STOCK }),
    'a gold lot': ws =>
      holding(ws, {
        name: 'Gold bar',
        assetClass: InvestmentAssetClass.METAL,
        metal: InvestmentMetal.GOLD,
        quantity: 1,
        unitWeight: 1,
        weightUnit: MetalWeightUnit.TROY_OUNCE,
        purity: 0.9999,
      }),
  };

  const presence = ({ workspaceId }: Ws) => dataPresence(statements, workspaceId);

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

    // The neighbour has one of everything.
    const neighbour = await workspace('Neighbour');
    const bank = await statement(neighbour);
    await rowWithoutStatement(neighbour, { statementId: bank.id });
    for (const create of Object.values(createdFirst)) {
      await create(neighbour);
    }
  });

  afterAll(async () => {
    await dataSource?.destroy();
    const admin = new Client({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  });

  it.each(Object.keys(createdFirst))(
    'a workspace with only %s has something to show, though it never uploaded a statement',
    async name => {
      const ws = await workspace(name.slice(0, 60));
      await createdFirst[name](ws);

      expect(await presence(ws)).toEqual({ lastUploadDate: null, hasData: true });
    },
  );

  it('an empty workspace has nothing, whatever its neighbour holds', async () => {
    const ws = await workspace('Empty');

    expect(await presence(ws)).toEqual({ lastUploadDate: null, hasData: false });
  });

  it('what the dashboard never shows leaves a workspace empty', async () => {
    const ws = await workspace('Only leftovers');
    // A statement in the trash takes its rows with it.
    const trashed = await statement(ws, { deletedAt: new Date() });
    await rowWithoutStatement(ws, { statementId: trashed.id });
    await bill(ws, { status: PayableStatus.ARCHIVED });
    await account(ws, { isActive: false });
    await subscription(ws, SubscriptionStatus.CANCELLED);
    await receipt(ws, ReceiptStatus.REJECTED);
    await dataSource
      .getRepository(CryptoWallet)
      .save({ workspaceId: ws.workspaceId, address: '0xdef', label: 'Old', isActive: false });
    // An empty investment account, as every workspace gets one seeded.
    await balanceAccount(ws);
    // A balance line set back to 0 keeps its older values.
    const emptied = await balanceAccount(ws);
    await typedValue(ws, emptied.id, 5000);
    await typedValue(ws, emptied.id, 0, '2026-04-10');

    expect(await presence(ws)).toEqual({ lastUploadDate: null, hasData: false });
  });

  it('a subscription found in statements that went to the trash leaves nothing behind', async () => {
    const ws = await workspace('Detected then trashed');
    for (const month of ['2026-01-05', '2026-02-05', '2026-03-05']) {
      const trashed = await statement(ws, { deletedAt: new Date() });
      await rowWithoutStatement(ws, {
        statementId: trashed.id,
        counterpartyName: 'ACME Stream',
        transactionDate: new Date(month),
      });
    }
    // Detection never asks the person, and trashing a statement leaves it in place.
    await subscription(ws, SubscriptionStatus.DETECTED);

    expect(await presence(ws)).toEqual({ lastUploadDate: null, hasData: false });
  });

  it('an uploaded statement is something to show, before any row is read from it', async () => {
    const ws = await workspace('Just uploaded');
    const uploaded = await statement(ws, { status: StatementStatus.UPLOADED });

    expect(await presence(ws)).toEqual({
      lastUploadDate: uploaded.createdAt.toISOString(),
      hasData: true,
    });
  });
});
