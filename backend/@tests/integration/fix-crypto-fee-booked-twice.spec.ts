/**
 * Integration test — network fees booked twice, against a real Postgres.
 *
 * Syncs older than `crypto_leg` stored a native coin leaving as one row with the
 * fee added in. For a transaction whose fee today's sync keeps apart it then
 * wrote the fee again. Rows of that age are seeded here as the old code wrote
 * them, today's real sync runs over the same chain, and the migration has to
 * make the coins add up to the balance the chain reports: once, for good, and
 * without touching a row that was right.
 */
import { randomUUID } from 'node:crypto';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Test } from '@nestjs/testing';
import { Client } from 'pg';
import { DataSource, type Repository } from 'typeorm';

import * as entityIndex from '../../src/entities';
import { CryptoWallet, Transaction, TransactionType, User, Workspace } from '../../src/entities';
import { FixCryptoFeeBookedTwice1796253000000 } from '../../src/migrations/1796253000000-FixCryptoFeeBookedTwice';
import { AuditService } from '../../src/modules/audit/audit.service';
import { BalanceService } from '../../src/modules/balance/balance.service';
import * as bookedFees from '../../src/modules/crypto/crypto-booked-fees';
import { finalizeTransfers } from '../../src/modules/crypto/crypto-transfer.mapper';
import { BitcoinClient } from '../../src/modules/crypto/bitcoin.client';
import { CryptoService } from '../../src/modules/crypto/crypto.service';
import { CryptoBalanceService } from '../../src/modules/crypto/crypto-balance.service';
import { CryptoCoinsService } from '../../src/modules/crypto/crypto-coins.service';
import { CryptoHoldingsService } from '../../src/modules/crypto/crypto-holdings.service';
import { builtInCoins } from '../helpers/coins-stub';
import { CryptoPriceService } from '../../src/modules/crypto/crypto-price.service';
import { CryptoSyncService } from '../../src/modules/crypto/crypto-sync.service';
import { SolanaRpcClient } from '../../src/modules/crypto/solana-rpc.client';
import { TronGridClient } from '../../src/modules/crypto/tron-grid.client';
import { tronHexToBase58 } from '../../src/modules/crypto/tron-transfer.mapper';
import { ExchangeRatesService } from '../../src/modules/exchange-rates/exchange-rates.service';
import { TransferPairingService } from '../../src/modules/transactions/services/transfer-pairing.service';

const BASE_URL = process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_fee_twice_${process.pid}`;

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

const ADDRESS = '0x1111111111111111111111111111111111111111';
const ROUTER = '0x3333333333333333333333333333333333333333';
const USDC = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const TRON_HEX = `41${'11'.repeat(20)}`;
const TRON_ADDRESS = tronHexToBase58(TRON_HEX);
const TIMESTAMP = '1794787200'; // 2026-11-16
const DAY = '2026-11-16';
const PRICES: Record<string, number> = { ETH: 2000, USDC: 1, TRX: 0.25 };

/** `units` coins of 18 decimals (6 for USDC), as the explorer writes them. */
const raw = (units: string, decimals: number): string => {
  const [whole, fraction = ''] = units.split('.');
  return BigInt(`${whole}${fraction.padEnd(decimals, '0')}`).toString();
};

interface ChainTx {
  hash: string;
  out?: string;
  gas?: string;
  usdcOut?: string;
  usdcIn?: string;
  /** Paid by a contract inside the transaction. */
  ethBack?: string;
  /** Plain ETH from someone else. */
  ethIn?: string;
  failed?: boolean;
}

/** What the old code left in the ledger, before the fee had a leg of its own. */
const OLD_CHAIN: ChainTx[] = [
  { hash: '0xopening', ethIn: '1', usdcIn: '500' },
  { hash: '0xcall', gas: '0.0006' },
  { hash: '0xclaim', gas: '0.0005', ethBack: '0.01' },
  { hash: '0xbuy', out: '0.0022', gas: '0.0004', usdcIn: '4.4' },
  { hash: '0xsell', gas: '0.0003', usdcOut: '100', ethBack: '0.05' },
  { hash: '0xsend', out: '0.5', gas: '0.00002' },
];
/** Written by today's code alone: a swap, a call that failed, two coins out at once. */
const NEW_CHAIN: ChainTx[] = [
  { hash: '0xnewswap', out: '0.1', gas: '0.0004', usdcIn: '200' },
  { hash: '0xnewfailed', out: '0.2', gas: '0.0002', failed: true },
  { hash: '0xnewtwo', out: '0.003', gas: '0.0004', usdcOut: '5' },
];
/** 1.06 in; 0.0006 + 0.0005 + 0.0026 + 0.0003 + 0.50002 + 0.1004 + 0.0002 + 0.0034 out. */
const ETH_BALANCE = 0.45198;
/** The gas of the first four of `OLD_CHAIN` a second time. */
const FEES_TWICE = 0.0018;

describe('FixCryptoFeeBookedTwice migration (real Postgres)', () => {
  vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

  let dataSource: DataSource;
  let sync: CryptoSyncService;
  let crypto: CryptoService;
  let txRepo: Repository<Transaction>;
  let walletRepo: Repository<CryptoWallet>;
  let userId: string;
  let workspaceId: string;
  let wallet: CryptoWallet;
  const chain: ChainTx[] = [];
  const rate = vi.fn(async () => 1);
  const migration = new FixCryptoFeeBookedTwice1796253000000();

  function explorerAnswer(url: string): unknown {
    const base = { timeStamp: TIMESTAMP, gasUsed: '0', gasPrice: '0', value: '0' };
    const list = (result: unknown[]) => ({ status: '1', result });
    if (url.includes('action=txlistinternal')) {
      return list(
        chain
          .filter(tx => tx.ethBack)
          .map(tx => ({ ...base, hash: tx.hash, from: ROUTER, to: ADDRESS, value: raw(tx.ethBack as string, 18) })),
      );
    }
    if (url.includes('action=txlist')) {
      return list(
        chain.map(tx =>
          tx.ethIn
            ? { ...base, hash: tx.hash, from: ROUTER, to: ADDRESS, value: raw(tx.ethIn, 18) }
            : {
                ...base,
                hash: tx.hash,
                from: ADDRESS,
                to: ROUTER,
                value: raw(tx.out ?? '0', 18),
                gasUsed: raw(tx.gas ?? '0', 18),
                gasPrice: '1',
                isError: tx.failed ? '1' : '0',
              },
        ),
      );
    }
    if (url.includes('action=tokentx')) {
      const token = { timeStamp: TIMESTAMP, contractAddress: USDC, tokenDecimal: '6' };
      return list([
        ...chain
          .filter(tx => tx.usdcIn)
          .map(tx => ({ ...token, hash: tx.hash, from: ROUTER, to: ADDRESS, value: raw(tx.usdcIn as string, 6) })),
        ...chain
          .filter(tx => tx.usdcOut)
          .map(tx => ({ ...token, hash: tx.hash, from: ADDRESS, to: ROUTER, value: raw(tx.usdcOut as string, 6) })),
      ]);
    }
    if (url.includes('action=balance')) return { status: '1', result: raw(String(ETH_BALANCE), 18) };
    if (url.includes('action=tokenlist')) return list([]);
    throw new Error(`Unexpected explorer call: ${url}`);
  }

  const sql = (text: string, params: unknown[] = []) => dataSource.query(text, params);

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

    const moduleRef = await Test.createTestingModule({
      providers: [
        CryptoSyncService,
        CryptoService,
        CryptoHoldingsService,
        CryptoBalanceService,
        BalanceService,
        TransferPairingService,
        { provide: CryptoCoinsService, useValue: builtInCoins() },
        {
          provide: CryptoPriceService,
          useValue: {
            getUsdPrice: vi.fn(async (_ids: unknown, asset: string) => PRICES[asset] ?? null),
            getCurrentUsdQuotes: vi.fn(async () => ({})),
            primeHistoricalPrices: vi.fn().mockResolvedValue(undefined),
          },
        },
        {
          provide: ExchangeRatesService,
          useValue: { getRate: rate, getRateOrNull: rate },
        },
        {
          provide: AuditService,
          useValue: { createEvent: vi.fn(), createBatchEvents: vi.fn(), logAction: vi.fn() },
        },
        {
          provide: TronGridClient,
          useValue: {
            getAccount: vi.fn(async () => ({ balance: 86_300_000 })),
            getTransactions: vi.fn(async () => [
              {
                txID: 'troncall',
                block_timestamp: Number(TIMESTAMP) * 1000,
                ret: [{ contractRet: 'SUCCESS', fee: 13_700_000 }],
                raw_data: {
                  contract: [
                    { type: 'TriggerSmartContract', parameter: { value: { owner_address: TRON_HEX } } },
                  ],
                },
              },
            ]),
            getTrc20Transfers: vi.fn(async () => []),
          },
        },
        { provide: BitcoinClient, useValue: {} },
        { provide: SolanaRpcClient, useValue: {} },
        ...ENTITIES.map(entity => ({
          provide: getRepositoryToken(entity),
          useValue: dataSource.getRepository(entity),
        })),
      ],
    }).compile();
    sync = moduleRef.get(CryptoSyncService);
    crypto = moduleRef.get(CryptoService);
    txRepo = dataSource.getRepository(Transaction);
    walletRepo = dataSource.getRepository(CryptoWallet);
    global.fetch = vi.fn(async (input: RequestInfo | URL) => ({
      ok: true,
      status: 200,
      json: async () => explorerAnswer(String(input)),
    })) as unknown as typeof fetch;

    const users = dataSource.getRepository(User);
    userId = (
      await users.save(
        users.create({
          email: `fees-${randomUUID()}@example.com`,
          passwordHash: 'x',
          name: 'Fee Tester',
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

  const newWorkspace = async (kind = 'standard') => {
    const { id } = await dataSource
      .getRepository(Workspace)
      .save({ name: 'Fee WS', currency: 'USD' });
    await sql('UPDATE workspaces SET kind = $2 WHERE id = $1', [id, kind]);
    return id;
  };
  const newWallet = (into: string, fields: Partial<CryptoWallet> = {}) =>
    walletRepo.save(
      walletRepo.create({
        workspaceId: into,
        address: ADDRESS,
        chainId: 1,
        connectedByUserId: userId,
        ...fields,
      }),
    );

  beforeEach(async () => {
    chain.length = 0;
    await sql('DELETE FROM transactions');
    await sql('DELETE FROM transaction_data_fixes');
    await sql('DELETE FROM crypto_wallets');
    workspaceId = await newWorkspace();
    wallet = await newWallet(workspaceId);
  });

  /** A row as `sync` writes it, unless `fields` says otherwise; `ago` minutes old. */
  const row = async (
    fields: Partial<Transaction> & { cryptoAsset: string; cryptoAmount: string },
    ago = 120,
  ): Promise<string> => {
    const type = fields.transactionType ?? TransactionType.EXPENSE;
    const money = Number(fields.cryptoAmount) * PRICES[fields.cryptoAsset];
    const amount = fields.amount === undefined ? Math.round(money * 100) / 100 : fields.amount;
    const verb = type === TransactionType.INCOME ? 'Received' : 'Sent';
    const { id } = await txRepo.save(
      txRepo.create({
        workspaceId,
        cryptoWalletId: wallet.id,
        cryptoTxHash: '0xpair',
        cryptoLeg: 'value',
        transactionDate: DAY as unknown as Date,
        counterpartyName: '0x3333…3333',
        counterpartyAccount: ROUTER,
        counterpartyBank: 'Ethereum',
        paymentPurpose: `${fields.cryptoLeg === 'fee' ? 'Network fee' : verb} ${fields.cryptoAmount} ${fields.cryptoAsset}`,
        debit: type === TransactionType.EXPENSE ? amount : null,
        credit: type === TransactionType.INCOME ? amount : null,
        currency: 'USD',
        transactionType: type,
        isVerified: true,
        ...fields,
        amount,
      }),
    );
    await sql(`UPDATE transactions SET created_at = now() - make_interval(secs => $2) WHERE id = $1`, [
      id,
      ago * 60,
    ]);
    return id;
  };
  /** An old row and the fee row a later sync added beside it. */
  const doubled = async (
    old: string,
    fee: string,
    value: Partial<Transaction> = {},
    feeRow: Partial<Transaction> = {},
  ) => ({
    value: await row({ cryptoAsset: 'ETH', cryptoAmount: old, ...value }),
    fee: await row({ cryptoAsset: 'ETH', cryptoAmount: fee, cryptoLeg: 'fee', ...feeRow }, 60),
  });
  const tokenIn = () =>
    row({ cryptoAsset: 'USDC', cryptoAmount: '4.4', transactionType: TransactionType.INCOME });

  const migrate = async (direction: 'up' | 'down') => {
    const runner = dataSource.createQueryRunner();
    try {
      await runner.startTransaction();
      await migration[direction](runner);
      await runner.commitTransaction();
    } finally {
      await runner.release();
    }
  };
  /** Every row whole, less what triggers write. */
  const everything = (): Promise<Array<{ id: string; row: Record<string, unknown> }>> =>
    sql(`SELECT id, to_jsonb(t) - '{ledger_dirty,ledger_posted_at,ledger_error,ledger_attempted_at,updated_at,return_changed_at}'::text[] AS row
           FROM transactions t ORDER BY id`);
  const of = async (id: string) => {
    const found = await txRepo.findOneBy({ id });
    if (!found) return null;
    const number = (value: number | null) => (value === null ? null : Number(value));
    return { ...found, amount: number(found.amount), debit: number(found.debit) };
  };
  /** Coins in minus coins out over the rows, a folded fee included. */
  const coins = async (asset: string, inWallet = wallet.id): Promise<number> => {
    const [{ n }] = await sql(
      `SELECT COALESCE(SUM(CASE WHEN crypto_asset = $2
                THEN crypto_amount * CASE WHEN transaction_type = 'income' THEN 1 ELSE -1 END ELSE 0 END
              - CASE WHEN crypto_fee_asset = $2 THEN crypto_fee_amount ELSE 0 END), 0)::float AS n
         FROM transactions WHERE crypto_wallet_id = $1`,
      [inWallet, asset],
    );
    return n;
  };

  /** The wallet as the old code left it, then synced by today's. */
  const seedOldThenSync = async () => {
    await seedOld();
    // What the sync did before it knew an old row's fee when it saw one.
    const known = vi.spyOn(bookedFees, 'transfersToBook');
    known.mockImplementation(async (_repo, _wallet, read) => finalizeTransfers(read));
    try {
      await sync.syncWallet(wallet);
    } finally {
      known.mockRestore();
    }
  };
  const seedOld = async () => {
    const old = (fields: Parameters<typeof row>[0]) => row(fields, 24 * 60);
    const income = TransactionType.INCOME;
    await old({ cryptoTxHash: '0xopening', cryptoAsset: 'ETH', cryptoAmount: '1', transactionType: income });
    await old({ cryptoTxHash: '0xopening', cryptoAsset: 'USDC', cryptoAmount: '500', transactionType: income });
    await old({ cryptoTxHash: '0xcall', cryptoAsset: 'ETH', cryptoAmount: '0.0006' });
    await old({ cryptoTxHash: '0xclaim', cryptoAsset: 'ETH', cryptoAmount: '0.0005' });
    await old({ cryptoTxHash: '0xbuy', cryptoAsset: 'ETH', cryptoAmount: '0.0026' });
    await old({ cryptoTxHash: '0xbuy', cryptoAsset: 'USDC', cryptoAmount: '4.4', transactionType: income });
    await old({ cryptoTxHash: '0xsell', cryptoAsset: 'ETH', cryptoAmount: '0.0003' });
    await old({ cryptoTxHash: '0xsell', cryptoAsset: 'USDC', cryptoAmount: '100' });
    await old({ cryptoTxHash: '0xsend', cryptoAsset: 'ETH', cryptoAmount: '0.50002' });
    chain.push(...OLD_CHAIN, ...NEW_CHAIN);
  };
  const spent = async () => (await crypto.getSummary(workspaceId, 3650)).expense;
  const received = async () => (await crypto.getSummary(workspaceId, 3650)).income;

  describe('a wallet synced by the old code and then by today’s', () => {
    it('adds up to the chain’s balance, stays so after the next sync, and goes back', async () => {
      await seedOldThenSync();
      expect(await coins('ETH')).toBeCloseTo(ETH_BALANCE - FEES_TWICE, 12);
      // Counted: call 1.20 twice, claim 1.00 twice, buy's fee 0.80, sell's fee 0.60 twice and the
      // 100 USDC sold, send 1000.04, new swap's fee 0.80, failed 0.40, two coins 6 + 5 + 0.80.
      expect(await spent()).toBeCloseTo(1119.44, 2);
      const before = await everything();

      await migrate('up');
      expect(await coins('ETH')).toBeCloseTo(ETH_BALANCE, 12);
      // Less the second 1.20, 1.00 and 0.60; the buy was already out of spending as a swap.
      expect(await spent()).toBeCloseTo(1116.64, 2);
      // The opening 2000 and 500, the claim's 20 and the 100 the USDC was sold for.
      expect(await received()).toBeCloseTo(2620, 2);

      const result = await sync.syncWallet(wallet);
      expect(result.imported).toBe(0);
      expect(await coins('ETH')).toBeCloseTo(ETH_BALANCE, 12);
      // The sale of USDC for ETH is two rows and a fee now, so the sync links it as a swap.
      expect(await spent()).toBeCloseTo(1016.64, 2);
      expect(await received()).toBeCloseTo(2520, 2);

      await sql(`UPDATE transactions SET transfer_pair_id = NULL, transfer_pair_source = NULL,
                        transfer_pair_kind = NULL WHERE crypto_tx_hash = '0xsell'`);
      await migrate('down');
      expect(await everything()).toEqual(before);
      expect(await sql('SELECT 1 FROM transaction_data_fixes')).toEqual([]);
    });

    it('does the same on Tron', async () => {
      wallet = await newWallet(workspaceId, { address: TRON_ADDRESS, chainId: 728126428 });
      await row({ cryptoTxHash: 'tronin', cryptoAsset: 'TRX', cryptoAmount: '100', transactionType: TransactionType.INCOME });
      await row({ cryptoTxHash: 'troncall', cryptoAsset: 'TRX', cryptoAmount: '13.7' });
      await row({ cryptoTxHash: 'troncall', cryptoAsset: 'TRX', cryptoAmount: '13.7', cryptoLeg: 'fee' }, 60);
      expect(await coins('TRX')).toBeCloseTo(72.6, 6);

      await migrate('up');
      expect((await sync.syncWallet(wallet)).imported).toBe(0);
      expect(await coins('TRX')).toBeCloseTo(86.3, 6);
    });

    it('adds no second fee when the first sync comes after the migration', async () => {
      await seedOld();
      await migrate('up');
      expect(await sql('SELECT 1 FROM transaction_data_fixes')).toEqual([]);

      await sync.syncWallet(wallet);
      expect(await coins('ETH')).toBeCloseTo(ETH_BALANCE, 12);
      const after = await everything();
      expect((await sync.syncWallet(wallet)).imported).toBe(0);
      expect(await everything()).toEqual(after);
    });

    it('does not wait for a rate for a fee the old row holds, nor keeps waiting for one', async () => {
      await row({ cryptoTxHash: '0xcall', cryptoAsset: 'ETH', cryptoAmount: '0.0006' });
      chain.push({ hash: '0xcall', gas: '0.0006' });
      const waits = (ref: string) => ({ ref, asset: 'ETH', currency: 'USD', day: DAY, side: 'expense' as const });
      await walletRepo.update(wallet.id, {
        awaitingRate: [waits('0xcall|ETH|fee|expense'), waits('0xother|ETH|fee|expense')],
      });
      rate.mockResolvedValue(null as never);
      try {
        await sync.syncWallet(wallet);
      } finally {
        rate.mockResolvedValue(1);
      }
      const { awaitingRate } = await walletRepo.findOneByOrFail({ id: wallet.id });
      expect(awaitingRate?.map(waiting => waiting.ref)).toEqual(['0xother|ETH|fee|expense']);
    });

    it.each([
      ['holds the amount sent alone', { cryptoAmount: '0.0022' }],
      ['is in another wallet', { cryptoAmount: '0.0026', wallet: true }],
      ['carries a fee of its own', { cryptoAmount: '0.0026', cryptoFeeAmount: '0.0004', cryptoFeeAsset: 'ETH' }],
      ['is a move', { cryptoAmount: '0.0026', cryptoLeg: 'move' as const }],
      ['came in', { cryptoAmount: '0.0026', transactionType: TransactionType.INCOME }],
    ])('still writes the fee when the stored row %s', async (_name, { wallet: other, ...fields }: never) => {
      chain.push({ hash: '0xbuy', out: '0.0022', gas: '0.0004', usdcIn: '4.4' });
      const id = await row({ cryptoTxHash: '0xbuy', cryptoAsset: 'ETH', ...(fields as { cryptoAmount: string }) });
      if (other) {
        const { id: walletId } = await newWallet(workspaceId, { address: USDC });
        await sql('UPDATE transactions SET crypto_wallet_id = $2 WHERE id = $1', [id, walletId]);
      }
      await sync.syncWallet(wallet);
      expect(await txRepo.countBy({ cryptoWalletId: wallet.id, cryptoLeg: 'fee' })).toBe(1);
    });

    it('leaves a wallet read only by today’s code as it is', async () => {
      chain.push(...NEW_CHAIN);
      await sync.syncWallet(wallet);
      const before = await everything();
      expect(before).toHaveLength(7);
      await migrate('up');
      expect(await everything()).toEqual(before);
    });
  });

  describe('the row it leaves', () => {
    it('takes the fee out of a row that held more, and keeps both', async () => {
      const ids = await doubled('0.0026', '0.0004');
      await tokenIn();
      await migrate('up');
      expect(await of(ids.value)).toMatchObject({
        cryptoAmount: '0.002200000000000000',
        amount: 4.4,
        debit: 4.4,
        paymentPurpose: 'Sent 0.0022 ETH',
        cryptoLeg: 'value',
      });
      expect(await of(ids.fee)).toMatchObject({ amount: 0.8, cryptoLeg: 'fee' });
    });

    it('takes out the fee’s share in the old row’s own currency', async () => {
      const ids = await doubled('0.0026', '0.0004', { currency: 'EUR', amount: 5.2 }, { amount: 3 });
      await migrate('up');
      expect(await of(ids.value)).toMatchObject({ amount: 4.4, currency: 'EUR' });
      expect(await of(ids.fee)).toMatchObject({ amount: 3, currency: 'USD' });
    });

    it('gives a fee row without a price the part that came out, so spending stays whole', async () => {
      const ids = await doubled(
        '0.0026',
        '0.0004',
        { currency: 'EUR', amount: 5.2 },
        { amount: null, paymentPurpose: 'Network fee 0.0004 ETH · no price for this date' },
      );
      await tokenIn();
      const before = await everything();
      await migrate('up');
      expect(await of(ids.fee)).toMatchObject({
        amount: 0.8,
        debit: 0.8,
        currency: 'EUR',
        paymentPurpose: 'Network fee 0.0004 ETH',
      });
      await migrate('down');
      expect(await everything()).toEqual(before);
    });

    it('takes the fee out when two coins went out for one that came in: today that reads "Swapped"', async () => {
      const ids = await doubled('0.0026', '0.0004');
      await row({ cryptoAsset: 'USDC', cryptoAmount: '5' });
      await row({ cryptoAsset: 'TRX', cryptoAmount: '40', transactionType: TransactionType.INCOME });
      await migrate('up');
      expect(await of(ids.value)).toMatchObject({ amount: 4.4 });
    });

    it('keeps the older of two rows that are the same fee, with its category and links', async () => {
      const category = await newCategory('Gas');
      const ids = await doubled('0.0006', '0.0006', { categoryId: category, categorySource: 'manual' });
      await tag(ids.value);
      await migrate('up');
      expect(await of(ids.fee)).toBeNull();
      expect(await of(ids.value)).toMatchObject({
        cryptoLeg: 'fee',
        paymentPurpose: 'Network fee 0.0006 ETH',
        amount: 1.2,
        categoryId: category,
      });
      expect(await sql('SELECT 1 FROM transaction_tags WHERE transaction_id = $1', [ids.value])).toHaveLength(1);
    });

    it('takes over a category picked by hand and a "counts as spending" tick from the row that goes', async () => {
      const guessed = await newCategory('Other');
      const picked = await newCategory('Gas');
      const ids = await doubled(
        '0.0006',
        '0.0006',
        { categoryId: guessed, categorySource: 'rule' },
        { categoryId: picked, categorySource: 'manual', countsAsFlow: true },
      );
      const before = await everything();
      await migrate('up');
      expect(await of(ids.value)).toMatchObject({
        categoryId: picked,
        categorySource: 'manual',
        countsAsFlow: true,
      });
      await migrate('down');
      expect(await everything()).toEqual(before);
    });

    it('does not let a guessed category replace one that is there', async () => {
      const kept = await newCategory('Other');
      const ids = await doubled(
        '0.0006',
        '0.0006',
        { categoryId: kept, categorySource: 'rule' },
        { categoryId: await newCategory('Gas'), categorySource: 'rule' },
      );
      await migrate('up');
      expect(await of(ids.value)).toMatchObject({ categoryId: kept });
    });

    it.each(['tag', 'comment'])('keeps the newer row when it has a %s', async link => {
      const ids = await doubled(
        '0.0006',
        '0.0006',
        {},
        { amount: null, ...(link === 'comment' ? { comments: 'gas for the vote' } : {}) },
      );
      if (link === 'tag') await tag(ids.fee);
      const before = await everything();
      await migrate('up');
      expect(await of(ids.value)).toBeNull();
      expect(await of(ids.fee)).toMatchObject({ cryptoLeg: 'fee', amount: 1.2, debit: 1.2 });
      await migrate('down');
      expect(await everything()).toEqual(before);
    });

    it('counts the fee as spending when the old row did', async () => {
      const ids = await doubled('0.0026', '0.0004', { countsAsFlow: true });
      const before = await everything();
      await migrate('up');
      expect(await of(ids.value)).toMatchObject({ amount: 4.4, countsAsFlow: true });
      expect(await of(ids.fee)).toMatchObject({ amount: 0.8, countsAsFlow: true });
      await migrate('down');
      expect(await everything()).toEqual(before);
    });

    it.each<[string, () => Promise<{ value: string; fee: string }>, string]>([
      ['priced at a rate 1% apart', () => doubled('0.026', '0.004', {}, { amount: 8.08 }), 'Sent 0.022 ETH'],
      ['of cents, rounded', () => doubled('0.000008', '0.000002'), 'Sent 0.000006 ETH'],
      [
        'whose edits left the money alone',
        async () => {
          const ids = await doubled('0.026', '0.004');
          await edited(ids.value, { amount: '52.00', comments: null }, { amount: 52, comments: 'March' });
          return ids;
        },
        'Sent 0.022 ETH',
      ],
    ])('still repairs a pair %s', async (_name, seed, text) => {
      const ids = await seed();
      await migrate('up');
      expect(await of(ids.value)).toMatchObject({ paymentPurpose: text });
    });

    it('takes nothing out a second time', async () => {
      const ids = await doubled('0.0026', '0.0004');
      await tokenIn();
      await migrate('up');
      await migrate('up');
      expect(await of(ids.value)).toMatchObject({ amount: 4.4, paymentPurpose: 'Sent 0.0022 ETH' });
    });

    it.each(['branch', 'payee', 'tax mark'])('keeps the newer row when only it has a %s', async what => {
      const own: Record<string, () => Promise<Partial<Transaction>>> = {
        branch: async () => ({
          branchId: (await sql(`INSERT INTO branches (workspace_id, user_id, name) VALUES ($1, $2, 'North') RETURNING id`, [workspaceId, userId]))[0].id,
        }),
        payee: async () => ({
          payeeId: (await sql(`INSERT INTO payees (workspace_id, name) VALUES ($1, 'Vote') RETURNING id`, [workspaceId]))[0].id,
          payeeSource: 'manual',
        }),
        'tax mark': async () => ({ taxRelevant: false }),
      };
      const fields = await own[what]();
      const ids = await doubled('0.0006', '0.0006', {}, fields);
      await migrate('up');
      expect(await of(ids.value)).toBeNull();
      expect(await of(ids.fee)).toMatchObject(fields);
    });

    it('keeps two private rows private, with the category their owner sees', async () => {
      const gas = await newCategory('Gas');
      const own = { isPrivate: true, ownerMemberId: await member(), privateCategoryId: gas };
      const both = await doubled('0.0006', '0.0006', own, own);
      await migrate('up');
      expect(await of(both.value)).toMatchObject({ isPrivate: true, privateCategoryId: gas });
      expect(await of(both.fee)).toBeNull();
    });

    it('repairs rows the ledger has booked, and lets it reverse the deleted one', async () => {
      const split = await doubled('0.0026', '0.0004');
      const merged = await doubled('0.0006', '0.0006', { cryptoTxHash: '0xcall' }, { cryptoTxHash: '0xcall' });
      for (const id of [split.value, split.fee, merged.value, merged.fee]) {
        await sql(
          `INSERT INTO journal_entries (workspace_id, entry_date, base_currency, source, source_transaction_id)
           VALUES ($1, $2, 'USD', 'transaction', $3)`,
          [workspaceId, DAY, id],
        );
      }
      await sql('UPDATE transactions SET ledger_dirty = false');
      await migrate('up');
      expect(await of(split.value)).toMatchObject({ amount: 4.4 });
      expect(await sql('SELECT ledger_dirty FROM transactions WHERE id = $1', [split.value])).toEqual([
        { ledger_dirty: true },
      ]);
      expect(await of(merged.value)).toMatchObject({ cryptoLeg: 'fee' });
      expect(await of(merged.fee)).toBeNull();
      expect(
        await sql('SELECT count(*)::int AS n FROM journal_entries WHERE workspace_id = $1 AND source_transaction_id IS NULL', [workspaceId]),
      ).toEqual([{ n: 1 }]);
    });

    it('sees one fee in two equal rows even beside two coins out', async () => {
      const ids = await doubled('0.0006', '0.0006');
      await row({ cryptoAsset: 'USDC', cryptoAmount: '5' });
      await migrate('up');
      expect(await of(ids.fee)).toBeNull();
    });
  });

  /** An edit as History keeps it. */
  const edited = (id: string, before: object, after: object) =>
    sql(
      `INSERT INTO audit_events (workspace_id, actor_type, actor_label, entity_type, entity_id, action, diff)
       VALUES ($1, 'user', 'Member One', 'transaction', $2, 'update', $3)`,
      [workspaceId, id, JSON.stringify({ before, after })],
    );
  const newCategory = async (name: string): Promise<string> =>
    (
      await sql(
        `INSERT INTO categories (workspace_id, name, type) VALUES ($1, $2, 'expense') RETURNING id`,
        [workspaceId, name],
      )
    )[0].id;
  const member = async (): Promise<string> =>
    (
      await sql(
        `INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'member')
         ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = 'member' RETURNING id`,
        [workspaceId, userId],
      )
    )[0].id;
  const tag = async (transactionId: string) => {
    const [{ id }] = await sql(
      `INSERT INTO tags (workspace_id, name) VALUES ($1, $2) RETURNING id`,
      [workspaceId, `t-${randomUUID()}`],
    );
    await sql('INSERT INTO transaction_tags (transaction_id, tag_id) VALUES ($1, $2)', [transactionId, id]);
  };

  /** One condition each: without it the case would be repaired. */
  const LEFT_ALONE: Record<string, () => Promise<unknown>> = {
    'a swap written by today’s code': async () => {
      await doubled('0.0026', '0.0004', { paymentPurpose: 'Swapped 0.0026 ETH' });
      await tokenIn();
    },
    'a send with its fee folded in': () =>
      doubled('0.0026', '0.0004', { cryptoFeeAmount: '0.0004', cryptoFeeAsset: 'ETH' }),
    'a send that names a fee it could not price': () =>
      doubled('0.0026', '0.0004', { paymentPurpose: 'Sent 0.0026 ETH (fee 0.0004 ETH)' }),
    'a row whose text someone edited': () =>
      doubled('0.0006', '0.0006', { paymentPurpose: 'Vote in March' }),
    'two rows of one sync': async () => {
      await row({ cryptoAsset: 'ETH', cryptoAmount: '0.0006' }, 60.5);
      await row({ cryptoAsset: 'ETH', cryptoAmount: '0.0006', cryptoLeg: 'fee' }, 60);
    },
    'two coins out and none in': async () => {
      await doubled('0.0026', '0.0004');
      await row({ cryptoAsset: 'USDC', cryptoAmount: '5' });
    },
    'an old row smaller than the fee': () => doubled('0.0004', '0.0006'),
    'two rows without a price': () => doubled('0.0006', '0.0006', { amount: null }, { amount: null }),
    'an old row corrected by hand': () => doubled('0.0026', '0.0004', { amount: 4.4 }),
    'an old row set to nothing by hand': () => doubled('0.0006', '0.0006', { amount: 0 }),
    'a fee row set to nothing by hand': () => doubled('0.0006', '0.0006', {}, { amount: 0 }),
    'a correction too small for the price to show': async () => {
      const ids = await doubled('0.5', '0.00002', { amount: 999.96 });
      await edited(ids.value, { amount: '1000.00', debit: '1000.00' }, { amount: 999.96, debit: 999.96 });
    },
    'a fee row edited since': async () => {
      const ids = await doubled('0.0026', '0.0004', {}, { amount: 0.79 });
      await edited(ids.fee, { amount: '0.80' }, { amount: 0.79 });
    },
    'an old row edited beside a fee without a price': async () => {
      const ids = await doubled('0.0026', '0.0004', { amount: 4.4 }, { amount: null });
      await edited(ids.value, { amount: '5.20' }, { amount: 4.4 });
    },
    'an old row on a filed return': () => doubled('0.0026', '0.0004', { taxLocked: true, taxAmount: 1 }),
    'a fee row on a filed return, without a price': () =>
      doubled('0.0026', '0.0004', {}, { taxLocked: true, taxAmount: 0, amount: null }),
    'one fee twice, the older on a filed return': () =>
      doubled('0.0006', '0.0006', { taxLocked: true, taxAmount: 0.2 }),
    'one fee twice, the newer on a filed return': () =>
      doubled('0.0006', '0.0006', {}, { taxLocked: true, taxAmount: 0.2 }),
    'a private old row beside a shared fee': async () =>
      doubled('0.0006', '0.0006', { isPrivate: true, ownerMemberId: await member() }),
    'a shared old row beside a private fee': async () =>
      doubled('0.0026', '0.0004', {}, { isPrivate: true, ownerMemberId: await member() }),
    'two private rows with different categories': async () => {
      const own = { isPrivate: true, ownerMemberId: await member() };
      await doubled(
        '0.0006',
        '0.0006',
        { ...own, privateCategoryId: await newCategory('Votes') },
        { ...own, privateCategoryId: await newCategory('Gas') },
      );
    },
    'a move between own wallets': () => doubled('0.0006', '0.0006', { cryptoLeg: 'move' }),
    'a split old row': () => doubled('0.0026', '0.0004', { splitGroupId: randomUUID(), splitIndex: 0 }),
    'a split fee row': () => doubled('0.0026', '0.0004', {}, { splitGroupId: randomUUID(), splitIndex: 0 }),
    'an old row flagged a duplicate': () => doubled('0.0006', '0.0006', { isDuplicate: true }),
    'a fee row flagged a duplicate': () => doubled('0.0006', '0.0006', {}, { isDuplicate: true }),
    'a fee row taken out of budgets': () => doubled('0.0006', '0.0006', {}, { excludedFromBudgets: true }),
    'a fee row someone linked': () => doubled('0.0006', '0.0006', {}, { transferPairId: randomUUID() }),
    'a lone fee someone linked': () => doubled('0.0006', '0.0006', { transferPairId: randomUUID() }),
    'an old row linked to another account’s row': async () => {
      const transferPairId = randomUUID();
      await doubled('0.0026', '0.0004', { transferPairId });
      await row({ cryptoAsset: 'ETH', cryptoAmount: '0.0026', cryptoTxHash: '0xother', transferPairId, transactionType: TransactionType.INCOME });
    },
    'an old row with tax worked out': () => doubled('0.0026', '0.0004', { taxAmount: 1 }),
    'two categories picked by hand': async () =>
      doubled(
        '0.0006',
        '0.0006',
        { categoryId: await newCategory('Votes'), categorySource: 'manual' },
        { categoryId: await newCategory('Gas'), categorySource: 'manual' },
      ),
    'two rows that both have something linked': async () => {
      const ids = await doubled('0.0006', '0.0006', { comments: 'mine' });
      await tag(ids.fee);
    },
    'an exchange’s rows': async () => {
      wallet = await newWallet(workspaceId, { address: null, kind: 'exchange' as never });
      await doubled('0.0006', '0.0006');
    },
    'a past version of a workspace': async () => {
      workspaceId = await newWorkspace('version');
      wallet = await newWallet(workspaceId);
      await doubled('0.0006', '0.0006');
    },
    'a fee of another transaction': () => doubled('0.0006', '0.0006', {}, { cryptoTxHash: '0xother' }),
    'a fee in another coin': () => doubled('0.0006', '0.0006', {}, { cryptoAsset: 'USDC', amount: null }),
    'the same transaction in another wallet': async () => {
      await row({ cryptoAsset: 'ETH', cryptoAmount: '0.0006' });
      wallet = await newWallet(workspaceId, { address: ROUTER });
      await row({ cryptoAsset: 'ETH', cryptoAmount: '0.0006', cryptoLeg: 'fee' }, 60);
    },
    'the same transaction in another workspace': async () => {
      await row({ cryptoAsset: 'ETH', cryptoAmount: '0.0006' });
      workspaceId = await newWorkspace();
      await row({ cryptoAsset: 'ETH', cryptoAmount: '0.0006', cryptoLeg: 'fee' }, 60);
    },
  };

  it.each(Object.keys(LEFT_ALONE))('leaves alone: %s', async name => {
    await LEFT_ALONE[name]();
    const before = await everything();
    expect(before.length).toBeGreaterThan(1);
    await migrate('up');
    expect(await everything()).toEqual(before);
    expect(await sql('SELECT 1 FROM transaction_data_fixes')).toEqual([]);
    await migrate('down');
  });

  describe('going back', () => {
    it('restores a deleted row without the category removed since', async () => {
      const ids = await doubled('0.0006', '0.0006', {}, { categoryId: await newCategory('Gas') });
      await migrate('up');
      await sql('UPDATE transactions SET category_id = NULL');
      await sql('DELETE FROM categories WHERE workspace_id = $1', [workspaceId]);
      await migrate('down');
      expect(await of(ids.fee)).toMatchObject({ categoryId: null, amount: 1.2 });
    });

    it('leaves the merged fee as it is when a sync wrote the coins that left beside it since', async () => {
      const other = await newWallet(workspaceId, { address: ROUTER });
      const ids = await doubled('0.0006', '0.0006');
      const untouched = await doubled('0.0026', '0.0004', { cryptoTxHash: '0xbuy' }, { cryptoTxHash: '0xbuy' });
      chain.push({ hash: '0xpair', out: '0.3', gas: '0.0006' });
      await migrate('up');
      await walletRepo.delete(other.id);
      expect((await sync.syncWallet(wallet)).imported).toBe(1);
      await migrate('down');
      expect(await of(ids.value)).toMatchObject({ cryptoLeg: 'fee' });
      expect(await of(ids.fee)).toBeNull();
      expect(await of(untouched.value)).toMatchObject({ amount: 5.2 });
    });

    it('restores a row confirmed before that was timed without a time', async () => {
      const ids = await doubled('0.0006', '0.0006');
      await sql('ALTER TABLE transactions DISABLE TRIGGER USER');
      await sql('UPDATE transactions SET verified_at = NULL');
      await sql('ALTER TABLE transactions ENABLE TRIGGER USER');
      await migrate('up');
      await migrate('down');
      expect(await of(ids.fee)).toMatchObject({ verifiedAt: null, isVerified: true });
    });

    it('restores nothing into a wallet that was removed, and forgets a deleted workspace', async () => {
      await doubled('0.0006', '0.0006');
      await migrate('up');
      await walletRepo.delete(wallet.id);
      await migrate('down');
      expect(await everything()).toEqual([]);

      wallet = await newWallet(workspaceId);
      await doubled('0.0006', '0.0006');
      await migrate('up');
      expect(await sql('SELECT 1 FROM transaction_data_fixes')).toHaveLength(2);
      await sql('DELETE FROM workspaces WHERE id = $1', [workspaceId]);
      expect(await sql('SELECT 1 FROM transaction_data_fixes')).toEqual([]);
      await migrate('down');
    });
  });
});
