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
import { walletCashSeries } from '../../src/modules/balance/balance-wallet-series';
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
/** A later window for a crypto row booked to an account. */
const BOOKED_FROM = `${new Date().getFullYear() - 1}-04-30`;
const BOOKED_TO = `${new Date().getFullYear() - 1}-05-31`;
const BOOKED_DAY = `${new Date().getFullYear() - 1}-05-15`;
const COIN_SOLD = 1000;

describe('net worth savings rate and crypto rows (real Postgres)', () => {
  vi.setConfig({ testTimeout: 180_000 });

  let dataSource: DataSource;
  let txRepo: Repository<Transaction>;
  let workspaceId: string;
  let walletId: string;
  let cryptoWalletId: string;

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
    cryptoWalletId = (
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

  /** `kept` from the cash line's own rows over the window, and the savings built on it. */
  async function savingsOver(from: string, to: string) {
    const cash = await walletCashSeries(
      // Every row here is in the account's own currency: no rate is looked up.
      { transactions: txRepo, exchangeRates: {} as ExchangeRatesService },
      workspaceId,
      [{ id: walletId, initialBalance: 0, currency: 'USD' }],
      [from, to],
    );
    const kept = (cash.get(to)?.get('USD') ?? 0) - (cash.get(from)?.get('USD') ?? 0);
    const converter = await CurrencyConverter.load(
      {} as ExchangeRatesService,
      'USD',
      [],
      workspaceId,
    );
    return buildSavings({
      transactionRepository: txRepo,
      workspaceId,
      converter,
      from,
      to,
      kept,
      leftOut: [],
    });
  }

  it('counts only the income whose money the cash line keeps', async () => {
    expect(await savingsOver(FROM, TO)).toEqual({
      income: SALARY,
      kept: SALARY - SPENT,
      rate: 20,
      missing: [],
    });
  });

  it('counts a crypto row booked to an account, as the cash line does', async () => {
    // A rule or an edit set the account: the cash line reads the row now.
    await txRepo.save(
      txRepo.create({
        workspaceId,
        walletId,
        cryptoWalletId,
        cryptoAsset: 'ETH',
        cryptoAmount: '1',
        cryptoTxHash: `0x${randomUUID().replace(/-/g, '')}`,
        cryptoLeg: 'value',
        transactionDate: new Date(BOOKED_DAY),
        counterpartyName: 'ACME Exchange',
        paymentPurpose: 'Payment',
        currency: 'USD',
        isVerified: true,
        transactionType: TransactionType.INCOME,
        amount: COIN_SOLD,
        credit: COIN_SOLD,
      }),
    );

    expect(await savingsOver(BOOKED_FROM, BOOKED_TO)).toEqual({
      income: COIN_SOLD,
      kept: COIN_SOLD,
      rate: 100,
      missing: [],
    });
  });
});
