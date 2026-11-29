/**
 * Integration test — the net worth savings rate leaves crypto rows out, against a real Postgres.
 *
 * The savings card divides `kept` (money the attribution found moving in and
 * out of the cash line) by income. Coins arriving on a synced address land on
 * the crypto line, whose growth is revaluation, never in `kept`: counting them
 * as income would sink the rate. Both sides are read here from the same seeded
 * rows, with the real queries.
 */
import { randomUUID } from 'node:crypto';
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
import { walletCashSeries } from '../../src/modules/balance/balance-cash-series';
import { CurrencyConverter } from '../../src/modules/exchange-rates/currency-converter';
import type { ExchangeRatesService } from '../../src/modules/exchange-rates/exchange-rates.service';
import { buildSavings } from '../../src/modules/net-worth/net-worth-attribution';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_net_worth_savings_crypto_${process.pid}`;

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

const FROM = `${new Date().getFullYear() - 1}-03-01`;
const TO = `${new Date().getFullYear() - 1}-03-31`;
const DAY = `${new Date().getFullYear() - 1}-03-15`;
const SALARY = 5000;
const SPENT = 4000;
const COIN_RECEIVED = 60000;

describe('net worth savings rate and crypto rows (real Postgres)', () => {
  vi.setConfig({ testTimeout: 180_000 });

  let dataSource: DataSource;
  let txRepo: Repository<Transaction>;
  let workspaceId: string;
  let walletId: string;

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
      await dataSource.getRepository(Workspace).save({ name: 'Savings WS', currency: 'USD' })
    ).id;
    const userId = (
      await dataSource.getRepository(User).save(
        dataSource.getRepository(User).create({
          email: `savings-crypto-${randomUUID()}@example.com`,
          passwordHash: 'x',
          name: 'Member One',
          workspaceId,
        }),
      )
    ).id;
    walletId = (
      await dataSource
        .getRepository(Wallet)
        .save({ workspaceId, userId, name: 'Everyday', currency: 'USD' })
    ).id;
    const cryptoWalletId = (
      await dataSource.getRepository(CryptoWallet).save({ workspaceId, address: '0xabc' })
    ).id;

    const row = (fields: Partial<Transaction>) =>
      txRepo.save(
        txRepo.create({
          workspaceId,
          transactionDate: new Date(DAY),
          counterpartyName: 'ACME Corp',
          paymentPurpose: 'Payment',
          currency: 'USD',
          isVerified: true,
          ...fields,
        }),
      );
    await row({
      walletId,
      transactionType: TransactionType.INCOME,
      amount: SALARY,
      credit: SALARY,
    });
    await row({
      walletId,
      transactionType: TransactionType.EXPENSE,
      amount: SPENT,
      debit: SPENT,
    });
    // A plain receive on a synced address, as crypto sync writes it: no
    // account, no transfer pair, the coins valued in fiat on the day.
    await row({
      cryptoWalletId,
      cryptoAsset: 'BTC',
      cryptoAmount: '1',
      cryptoTxHash: `0x${randomUUID().replace(/-/g, '')}`,
      cryptoLeg: 'value',
      counterpartyName: 'ACME Exchange',
      transactionType: TransactionType.INCOME,
      amount: COIN_RECEIVED,
      credit: COIN_RECEIVED,
    });
  }, 180_000);

  afterAll(async () => {
    await dataSource?.destroy();
    const admin = new Client({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  }, 60_000);

  it('counts only the income whose money the cash line keeps', async () => {
    // What `kept` is built from: the cash line's own rows over the window.
    const cash = await walletCashSeries(
      txRepo,
      workspaceId,
      [{ id: walletId, initialBalance: 0, currency: 'USD' }],
      [FROM, TO],
    );
    const kept = (cash.get(TO)?.get('USD') ?? 0) - (cash.get(FROM)?.get('USD') ?? 0);
    expect(kept).toBe(SALARY - SPENT);

    const converter = await CurrencyConverter.load(
      {} as ExchangeRatesService,
      'USD',
      [],
      workspaceId,
    );
    const savings = await buildSavings({
      transactionRepository: txRepo,
      workspaceId,
      converter,
      from: FROM,
      to: TO,
      kept,
      leftOut: [],
    });

    expect(savings).toEqual({ income: SALARY, kept: SALARY - SPENT, rate: 20 });
  });
});
