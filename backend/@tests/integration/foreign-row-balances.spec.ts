/**
 * Integration test — a row in another currency on an account, against a real Postgres.
 *
 * The Accounts page converts such a row into the account's currency at the
 * rate of the row's own day (`walletLedgers`). The dashboard's opening balance,
 * the paycheck plan's accounts and a budget's account impact read the same
 * account, so they must come to the same balance, not add the row 1:1.
 */
import { Client } from 'pg';
import { DataSource } from 'typeorm';

import * as entityIndex from '../../src/entities';
import { Transaction, TransactionType, User, Wallet, Workspace } from '../../src/entities';
import { BudgetsService } from '../../src/modules/budgets/budgets.service';
import { spendableBalance } from '../../src/modules/dashboard/opening-balance';
import type { ExchangeRatesService } from '../../src/modules/exchange-rates/exchange-rates.service';
import { readSpendingAccounts } from '../../src/modules/forecast/paycheck-data';
import { walletLedgers } from '../../src/modules/wallets/wallet-ledger';
import { workspaceCurrencyStub } from '../helpers/workspace-currency-stub';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_foreign_row_balances_${process.pid}`;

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

const OPENING_USD = 2000;
const SPENT_JPY = 10_000;
const ROW_DAY = `${new Date().getFullYear() - 1}-06-12`;
/** Yen to dollars on the row's day; today's rate differs, so a later-day rate shows. */
const RATE_ON_ROW_DAY = 0.0065;
const RATE_TODAY = 0.007;
const EXPECTED_USD = OPENING_USD - SPENT_JPY * RATE_ON_ROW_DAY;

describe('a foreign-currency row on an account (real Postgres)', () => {
  vi.setConfig({ testTimeout: 180_000 });

  let dataSource: DataSource;
  let workspaceId: string;
  let walletId: string;
  const rates = {
    getRateOrNull: vi.fn(async (from: string, to: string, date?: Date | string) => {
      if (from === to) return 1;
      if (from !== 'JPY' || to !== 'USD') return null;
      const day = typeof date === 'string' ? date.slice(0, 10) : date?.toISOString().slice(0, 10);
      return day === ROW_DAY ? RATE_ON_ROW_DAY : RATE_TODAY;
    }),
  };
  const exchangeRates = rates as unknown as ExchangeRatesService;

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

    workspaceId = (
      await dataSource.getRepository(Workspace).save({ name: 'Dollars WS', currency: 'USD' })
    ).id;
    const users = dataSource.getRepository(User);
    const userId = (
      await users.save(
        users.create({
          email: 'member-1@example.com',
          passwordHash: 'x',
          name: 'Member One',
          workspaceId,
        }),
      )
    ).id;
    walletId = (
      await dataSource.getRepository(Wallet).save({
        workspaceId,
        userId,
        name: 'Checking',
        type: 'checking',
        currency: 'USD',
        initialBalance: OPENING_USD,
      })
    ).id;
    const transactions = dataSource.getRepository(Transaction);
    await transactions.save(
      transactions.create({
        workspaceId,
        walletId,
        transactionDate: new Date(ROW_DAY),
        counterpartyName: 'ACME Store - Wireless Buds',
        paymentPurpose: 'Receipt',
        currency: 'JPY',
        transactionType: TransactionType.EXPENSE,
        amount: SPENT_JPY,
        debit: SPENT_JPY,
        credit: null,
        isVerified: true,
      }),
    );
    // Running every migration can take longer than the default hook timeout on a busy Postgres.
  }, 300_000);

  afterAll(async () => {
    await dataSource?.destroy();
    const admin = new Client({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  }, 300_000);

  it('the Accounts page rule converts the row at its own day', async () => {
    const ledgers = await walletLedgers(
      dataSource.getRepository(Transaction),
      exchangeRates,
      workspaceId,
      [{ id: walletId, currency: 'USD' }],
    );

    expect(OPENING_USD + (ledgers.get(walletId)?.net ?? 0)).toBeCloseTo(EXPECTED_USD, 2);
  });

  it('the dashboard opening balance reads the account the same way', async () => {
    const balance = await spendableBalance(
      dataSource.getRepository(Transaction),
      exchangeRates,
      workspaceId,
      {
        convert: async amount => Number(amount),
        allTime: async () => Number.NaN,
      },
    );

    expect(balance).toBeCloseTo(EXPECTED_USD, 2);
  });

  it('the paycheck plan starts the account from the same balance', async () => {
    const [account] = await readSpendingAccounts(
      dataSource.getRepository(Transaction),
      exchangeRates,
      workspaceId,
    );

    expect(account).toMatchObject({ id: walletId, currency: 'USD' });
    expect(Number(account.balance)).toBeCloseTo(EXPECTED_USD, 2);
  });

  it('a budget tells what an expense leaves on the account from the same balance', async () => {
    const budgets = new BudgetsService(
      dataSource.getRepository(entityIndex.Budget),
      dataSource.getRepository(Transaction),
      dataSource.getRepository(entityIndex.Goal),
      {} as never,
      {} as never,
      workspaceCurrencyStub() as never,
      undefined,
      dataSource.getRepository(Wallet),
      exchangeRates,
    );

    const impact = await budgets.getImpact(workspaceId, {
      categoryId: '00000000-0000-4000-8000-000000000001',
      amount: 100,
      currency: 'USD',
      walletId,
    });

    expect(impact.account?.balance).toBeCloseTo(EXPECTED_USD, 2);
    expect(impact.account?.balanceAfter).toBeCloseTo(EXPECTED_USD - 100, 2);
    expect(impact.account?.overdraws).toBe(false);
  });
});
