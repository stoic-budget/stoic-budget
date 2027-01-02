/**
 * Integration test — moves between the user's own places are not sales (#695).
 *
 * Real tables, real unique index and the real cost-basis query; the chain, the
 * price feed and the rates are stubbed. Invented wallets and amounts.
 *
 * Case 2 of the issue: 1 ETH bought on Coinbase when it was worth 1,000, sent
 * to the user's own wallet when it was worth 3,000. Before, the arrival counted
 * as a second purchase: two lots, an average of 2,000, half the gain.
 */
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { DataSource, type Repository } from 'typeorm';
import { builtInCoins } from '../helpers/coins-stub';

import * as entityIndex from '../../src/entities';
import {
  CryptoWallet,
  CryptoWalletKind,
  Transaction,
  TransactionType,
  User,
  Workspace,
} from '../../src/entities';
import { CryptoHoldingsService } from '../../src/modules/crypto/crypto-holdings.service';
import { CryptoImportService } from '../../src/modules/crypto/crypto-import.service';
import { CryptoOwnMovesSubscriber } from '../../src/modules/crypto/crypto-own-moves.subscriber';
import { CryptoSyncService } from '../../src/modules/crypto/crypto-sync.service';
import { pairExchangeMoves } from '../../src/modules/crypto/crypto-exchange-moves';
import { unlinkAndRemember } from '../../src/modules/transactions/services/transfer-pair-rejections';
import { TransferPairingService } from '../../src/modules/transactions/services/transfer-pairing.service';
import { TransferPairRejection } from '../../src/entities/transfer-pair-rejection.entity';
import { TransferPairSource } from '../../src/entities/transaction.entity';
import { joinLoneMove } from '../../src/modules/transactions/services/transfer-pair-lone-move';
import { deriveAddresses } from '../../src/modules/crypto/bitcoin-xpub';
import { BITCOIN_CHAIN_ID } from '../../src/modules/crypto/crypto.constants';
import { OWN_ADDRESS_WINDOW } from '../../src/modules/crypto/own-addresses';
import type { ChainTransfer } from '../../src/modules/crypto/crypto-transfer.mapper';

const BASE_URL = process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_crypto_own_moves_${process.pid}`;

function scratchUrl(database: string): string {
  const url = new URL(BASE_URL);
  url.pathname = `/${database}`;
  return url.toString();
}

const ENTITIES = Object.values(entityIndex).filter(
  (value): value is Function => typeof value === 'function',
);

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

const BOUGHT_AT = 1000;
const WORTH_NOW = 3000;
/** ETH was worth 1,000 until May, 3,000 after. */
const priceOn = (date: Date): number => (date < new Date('2026-05-01') ? BOUGHT_AT : WORTH_NOW);

const MY_WALLET = '0x1111111111111111111111111111111111111111';
const KRAKEN_HOT_WALLET = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';
const KRAKEN_CSV = [
  '"txid","refid","time","type","subtype","aclass","asset","wallet","amount","fee","balance"',
  '"K1","R1","2026-03-02 09:00:00","trade","","currency","XETH","spot",1,0,1',
  '"K2","R2","2026-06-01 09:00:00","withdrawal","","currency","XETH","spot",-1,0,0',
].join('\n');
/** The arrival's hash on the chain: the evidence an automatic link needs. */
const ARRIVAL_HASH = `0x${'a1'.repeat(32)}`;
/** Coinbase writes where a send went into its notes: the address, not which transfer. */
const COINBASE_CSV = [
  'ID,Timestamp,Transaction Type,Asset,Quantity Transacted,Price Currency,Price at Transaction,Subtotal,Total (inclusive of fees and/or spread),Fees and/or Spread,Notes',
  'cb1,2026-03-02T09:00:00Z,Buy,ETH,1,USD,1000,1000,1000,0,Bought 1 ETH',
  `cb2,2026-06-01T09:00:00Z,Send,ETH,-1,USD,3000,,,,Sent 1 ETH to ${MY_WALLET}`,
].join('\n');
/** The same send, with the chain transfer's hash in its notes. */
const COINBASE_TXID_CSV = COINBASE_CSV.replace(
  `to ${MY_WALLET}`,
  `to ${MY_WALLET} in transaction ${ARRIVAL_HASH}`,
);
const ARRIVAL: ChainTransfer = {
  hash: ARRIVAL_HASH,
  timestamp: Date.parse('2026-06-01T12:00:00Z') / 1000,
  asset: 'ETH',
  amount: '1',
  direction: 'in',
  counterparty: KRAKEN_HOT_WALLET,
};

describe('own moves in the cost basis (real Postgres, #695)', () => {
  vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

  let dataSource: DataSource;
  let txRepo: Repository<Transaction>;
  let walletRepo: Repository<CryptoWallet>;
  let holdings: CryptoHoldingsService;
  let importer: CryptoImportService;
  let sync: CryptoSyncService;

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
    walletRepo = dataSource.getRepository(CryptoWallet);
    const workspaceRepo = dataSource.getRepository(Workspace);
    const prices = {
      getUsdPrice: vi.fn(async (_ids: unknown, _asset: string, date: Date) => priceOn(date)),
      storedUsdPrice: vi.fn(async () => null),
      getCurrentUsdQuotes: vi.fn(async () => ({ ETH: { price: WORTH_NOW, asOf: null } })),
      primeHistoricalPrices: vi.fn().mockResolvedValue(undefined),
      neverPriced: vi.fn(() => false),
    };
    const rates = { getRateOrNull: vi.fn(async () => 1) };
    const balance = { writePortfolioSnapshot: vi.fn().mockResolvedValue(undefined) };
    holdings = new CryptoHoldingsService(
      walletRepo,
      txRepo,
      workspaceRepo,
      prices as never,
      rates as never,
      builtInCoins() as never,
    );
    importer = new CryptoImportService(
      walletRepo,
      txRepo,
      prices as never,
      rates as never,
      holdings,
      balance as never,
      builtInCoins() as never,
      { createEvent: vi.fn() } as never,
    );
    sync = new CryptoSyncService(
      walletRepo,
      txRepo,
      workspaceRepo,
      prices as never,
      rates as never,
      {} as never,
      {} as never,
      {} as never,
      { detectAndApply: vi.fn().mockResolvedValue({ found: 0, paired: 0 }) } as never,
      balance as never,
    );
    (sync as unknown as { readChain: () => Promise<unknown> }).readChain = async () => ({
      balances: [{ asset: 'ETH', amount: '1' }],
      transfers: [ARRIVAL],
    });
  });

  afterAll(async () => {
    await dataSource?.destroy();
    const admin = new Client({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  });

  async function newWorkspace(): Promise<{ workspaceId: string; userId: string }> {
    const workspaceId = (
      await dataSource.getRepository(Workspace).save({ name: 'Own moves', currency: 'USD' })
    ).id;
    const users = dataSource.getRepository(User);
    const userId = (
      await users.save(
        users.create({
          email: `member-${randomUUID()}@example.com`,
          passwordHash: 'x',
          name: 'Member One',
          workspaceId,
        }),
      )
    ).id;
    return { workspaceId, userId };
  }

  const onchainWallet = (workspaceId: string, address: string, chainId = 1) =>
    walletRepo.save(
      walletRepo.create({ workspaceId, address, chainId, label: 'Mine', balances: [] }),
    );

  async function expectOneMoveCarryingItsCost(workspaceId: string): Promise<void> {
    const { holdings: held } = await holdings.getHoldings(workspaceId, 'USD');
    const eth = held.find(holding => holding.asset === 'ETH');

    // One coin, bought for 1,000 and worth 3,000: 2,000 of gain, not 1,000.
    expect(eth).toMatchObject({ amount: '1', avgCost: BOUGHT_AT, cost: BOUGHT_AT });
    expect(eth?.unrealized).toBeCloseTo(WORTH_NOW - BOUGHT_AT, 2);
    expect((await holdings.realizedGains(workspaceId)).disposals).toEqual([]);

    // The arrival is the other half of the withdrawal's pair: no income.
    const [withdrawal] = await txRepo.find({ where: { workspaceId, cryptoLeg: 'move' } });
    const [arrival] = await txRepo.find({ where: { workspaceId, cryptoTxHash: ARRIVAL.hash } });
    expect(arrival.transferPairId).toBe(withdrawal.transferPairId);
    expect(arrival.cryptoLeg).toBe('value');
  }

  it('an exchange withdrawal to the own wallet carries its cost (export first, then the wallet)', async () => {
    const { workspaceId, userId } = await newWorkspace();
    await importer.importCsv(workspaceId, userId, COINBASE_TXID_CSV);
    const wallet = await onchainWallet(workspaceId, MY_WALLET);

    await sync.syncWallet(wallet);

    await expectOneMoveCarryingItsCost(workspaceId);
  });

  it('pairs the same way when the wallet was synced before the export came in', async () => {
    const { workspaceId, userId } = await newWorkspace();
    const wallet = await onchainWallet(workspaceId, MY_WALLET);
    await sync.syncWallet(wallet);

    await importer.importCsv(workspaceId, userId, COINBASE_TXID_CSV);

    await expectOneMoveCarryingItsCost(workspaceId);
  });

  it('a second sync reads the arrival again and writes nothing new', async () => {
    const { workspaceId, userId } = await newWorkspace();
    await importer.importCsv(workspaceId, userId, COINBASE_TXID_CSV);
    const wallet = await onchainWallet(workspaceId, MY_WALLET);
    await sync.syncWallet(wallet);

    await expect(sync.syncWallet(wallet)).resolves.toEqual({ imported: 0, skipped: 1 });
    await expectOneMoveCarryingItsCost(workspaceId);
  });

  it.each([
    ['Kraken, which names nothing', KRAKEN_CSV],
    ['Coinbase, which names only the wallet', COINBASE_CSV],
  ])('does not link automatically a withdrawal the export does not tie to the transfer: %s', async (_case, csv) => {
    const { workspaceId, userId } = await newWorkspace();
    await importer.importCsv(workspaceId, userId, csv);
    const wallet = await onchainWallet(workspaceId, MY_WALLET);

    await sync.syncWallet(wallet);

    const [arrival] = await txRepo.find({ where: { workspaceId, cryptoTxHash: ARRIVAL.hash } });
    expect(arrival.transferPairId).toBeNull();
  });

  it('a Coinbase send to the wallet, linked by hand, carries its cost', async () => {
    const { workspaceId, userId } = await newWorkspace();
    await importer.importCsv(workspaceId, userId, COINBASE_CSV);
    await sync.syncWallet(await onchainWallet(workspaceId, MY_WALLET));
    const [withdrawal] = await txRepo.find({ where: { workspaceId, cryptoLeg: 'move' } });
    const [arrival] = await txRepo.find({ where: { workspaceId, cryptoTxHash: ARRIVAL.hash } });
    const pairing = new TransferPairingService(
      txRepo,
      dataSource.getRepository(TransferPairRejection),
      { getRateOrNull: vi.fn(async () => 1) } as never,
    );

    await pairing.link(workspaceId, arrival.id, withdrawal.id);

    await expectOneMoveCarryingItsCost(workspaceId);
  });

  describe('links racing for one move, and rows that are no coin', () => {
    const pairing = () =>
      new TransferPairingService(
        txRepo,
        dataSource.getRepository(TransferPairRejection),
        { getRateOrNull: vi.fn(async () => 1) } as never,
      );
    /** A workspace with a lone exchange move and two free incoming rows on the wallet. */
    async function racingSetup(csv: string) {
      const { workspaceId, userId } = await newWorkspace();
      await importer.importCsv(workspaceId, userId, csv);
      const wallet = await onchainWallet(workspaceId, MY_WALLET);
      const received = (hash: string, eth: string) =>
        txRepo.save(
          txRepo.create({
            workspaceId,
            cryptoWalletId: wallet.id,
            cryptoAsset: 'ETH',
            cryptoAmount: eth,
            cryptoTxHash: hash,
            cryptoLeg: 'value',
            counterpartyName: 'Ethereum address',
            paymentPurpose: `Received ${eth} ETH`,
            transactionDate: new Date('2026-06-01'),
            transactionType: TransactionType.INCOME,
            amount: 3000,
            currency: 'USD',
            isVerified: true,
          }),
        );
      const first = await received(ARRIVAL_HASH, '1');
      const second = await received('0xsecond', '0.5');
      const [move] = await txRepo.find({ where: { workspaceId, cryptoLeg: 'move' } });
      const legs = () =>
        txRepo.count({ where: { workspaceId, transferPairId: move.transferPairId as string } });
      return { workspaceId, move, first, second, legs };
    }

    it('two joins in open transactions: the second waits and is refused (T1)', async () => {
      const { workspaceId, move, first, second, legs } = await racingSetup(KRAKEN_CSV);
      const one = dataSource.createQueryRunner();
      const two = dataSource.createQueryRunner();
      await Promise.all([one.connect(), two.connect()]);
      await one.startTransaction();
      await two.startTransaction();
      const pairId = move.transferPairId as string;

      const joinedFirst = await joinLoneMove(
        one.manager.getRepository(Transaction),
        workspaceId,
        pairId,
        first.id,
        TransferPairSource.MANUAL,
      );
      const secondJoin = joinLoneMove(
        two.manager.getRepository(Transaction),
        workspaceId,
        pairId,
        second.id,
        TransferPairSource.AUTO,
      );
      await new Promise(resolve => setTimeout(resolve, 300));
      await one.commitTransaction();
      const joinedSecond = await secondJoin;
      await two.commitTransaction();
      await Promise.all([one.release(), two.release()]);

      expect([joinedFirst, joinedSecond]).toEqual([true, false]);
      expect(await legs()).toBe(2);
    });

    it('a manual link during auto-linking never makes a pair of three', async () => {
      for (let run = 0; run < 5; run += 1) {
        const { workspaceId, move, second, legs } = await racingSetup(COINBASE_TXID_CSV);

        await Promise.allSettled([
          pairExchangeMoves(txRepo, workspaceId),
          pairing().link(workspaceId, second.id, move.id),
        ]);

        expect(await legs()).toBe(2);
      }
    });

    it('a bank row is not offered an exchange move, and linking it is refused (T2)', async () => {
      const { workspaceId, move } = await racingSetup(KRAKEN_CSV);
      const bank = await txRepo.save(
        txRepo.create({
          workspaceId,
          counterpartyName: 'ACME Store',
          paymentPurpose: 'Invoice 42',
          transactionDate: new Date('2026-06-01'),
          transactionType: TransactionType.INCOME,
          amount: 2500,
          credit: 2500,
          currency: 'USD',
          isVerified: true,
        }),
      );

      const offered = await pairing().candidates(workspaceId, bank.id);
      expect(offered.map(row => row.id)).not.toContain(move.id);
      // Its own reason, not "already part of a transfer".
      await expect(pairing().link(workspaceId, bank.id, move.id)).rejects.toMatchObject({
        status: 409,
        response: expect.objectContaining({ code: 'TRANSACTION_TRANSFER_DIFFERENT_ASSET' }),
      });
      expect((await txRepo.findOneByOrFail({ id: bank.id })).transferPairId).toBeNull();
    });
  });

  it('does not link a receipt from before the coins left, with only the address named (N1)', async () => {
    const { workspaceId, userId } = await newWorkspace();
    await importer.importCsv(workspaceId, userId, COINBASE_CSV);
    (sync as unknown as { readChain: () => Promise<unknown> }).readChain = async () => ({
      balances: [{ asset: 'ETH', amount: '0.97' }],
      transfers: [
        { ...ARRIVAL, hash: '0xearlier', amount: '0.97', timestamp: Date.parse('2026-05-30T10:00:00Z') / 1000 },
      ],
    });

    try {
      await sync.syncWallet(await onchainWallet(workspaceId, MY_WALLET));
    } finally {
      (sync as unknown as { readChain: () => Promise<unknown> }).readChain = async () => ({
        balances: [{ asset: 'ETH', amount: '1' }],
        transfers: [ARRIVAL],
      });
    }

    const [earlier] = await txRepo.find({ where: { workspaceId, cryptoTxHash: '0xearlier' } });
    expect(earlier.transferPairId).toBeNull();
  });

  describe('linking by hand what the export did not name', () => {
    let pairing: TransferPairingService;
    let workspaceId: string;
    let withdrawal: Transaction;
    let arrival: Transaction;

    beforeAll(async () => {
      pairing = new TransferPairingService(
        txRepo,
        dataSource.getRepository(TransferPairRejection),
        { getRateOrNull: vi.fn(async () => 1) } as never,
      );
      let userId: string;
      ({ workspaceId, userId } = await newWorkspace());
      await importer.importCsv(workspaceId, userId, KRAKEN_CSV);
      await sync.syncWallet(await onchainWallet(workspaceId, MY_WALLET));
      [withdrawal] = await txRepo.find({ where: { workspaceId, cryptoLeg: 'move' } });
      [arrival] = await txRepo.find({ where: { workspaceId, cryptoTxHash: ARRIVAL.hash } });
    });

    it('offers the withdrawal for the arrival, and the link carries its cost', async () => {
      const offered = await pairing.candidates(workspaceId, arrival.id);
      expect(offered.map(row => row.id)).toContain(withdrawal.id);

      const pairId = await pairing.link(workspaceId, arrival.id, withdrawal.id);

      // The arrival joins the withdrawal's own pair: no second purchase.
      expect(pairId).toBe(withdrawal.transferPairId);
      expect((await txRepo.findOneByOrFail({ id: arrival.id })).transferPairSource).toBe('manual');
      await expectOneMoveCarryingItsCost(workspaceId);
    });

    it('still refuses a row in a real two-row pair', async () => {
      const other = await txRepo.save(
        txRepo.create({
          ...arrival,
          id: undefined,
          cryptoTxHash: '0xother',
          transferPairId: null,
          transferPairSource: null,
          transferPairKind: null,
        }),
      );

      await expect(pairing.link(workspaceId, other.id, withdrawal.id)).rejects.toMatchObject({
        status: 409,
      });
    });

    it('refuses a row of another workspace', async () => {
      const stranger = await newWorkspace();
      await importer.importCsv(stranger.workspaceId, stranger.userId, KRAKEN_CSV);
      const [theirs] = await txRepo.find({
        where: { workspaceId: stranger.workspaceId, cryptoLeg: 'move' },
      });

      await expect(pairing.link(workspaceId, arrival.id, theirs.id)).rejects.toMatchObject({
        status: 404,
      });
      expect((await txRepo.findOneByOrFail({ id: theirs.id })).transferPairId).toBe(
        theirs.transferPairId,
      );
    });

    it('unlinking the manual link gives the withdrawal its own pair back', async () => {
      await pairing.unlink(workspaceId, arrival.id);

      const after = await txRepo.findOneByOrFail({ id: withdrawal.id });
      expect(after.transferPairId).not.toBeNull();
      expect(after.transferPairId).not.toBe(withdrawal.transferPairId);
      expect((await txRepo.findOneByOrFail({ id: arrival.id })).transferPairId).toBeNull();
    });
  });

  it('unlinking a wrong link gives the withdrawal back its own pair, and it is not linked again', async () => {
    const { workspaceId, userId } = await newWorkspace();
    await importer.importCsv(workspaceId, userId, COINBASE_TXID_CSV);
    const wallet = await onchainWallet(workspaceId, MY_WALLET);
    await sync.syncWallet(wallet);
    const [withdrawal] = await txRepo.find({ where: { workspaceId, cryptoLeg: 'move' } });

    await unlinkAndRemember(dataSource.manager, workspaceId, withdrawal.transferPairId as string);
    await pairExchangeMoves(txRepo, workspaceId);

    const after = await txRepo.findOneByOrFail({ id: withdrawal.id });
    const [arrival] = await txRepo.find({ where: { workspaceId, cryptoTxHash: ARRIVAL.hash } });
    // Still no spending: a pair of one again, as the export booked it.
    expect(after.transferPairId).not.toBeNull();
    expect(after.transferPairId).not.toBe(withdrawal.transferPairId);
    expect(arrival.transferPairId).toBeNull();
  });

  it('does not take a move inside the exchange for a withdrawal to the wallet', async () => {
    // Binance: 1 ETH bought, half moved from spot to funding; a friend pays the wallet 0.49 ETH that day.
    const { workspaceId, userId } = await newWorkspace();
    await importer.importCsv(
      workspaceId,
      userId,
      [
        'User_ID,UTC_Time,Account,Operation,Coin,Change,Remark',
        '123,2026-03-02 08:00:00,Spot,Transaction Buy,ETH,1,',
        '123,2026-06-01 08:00:00,Spot,Transfer Between Main and Funding Wallet,ETH,-0.5,',
        '123,2026-06-01 08:00:00,Funding,Transfer Between Main and Funding Wallet,ETH,0.5,',
      ].join('\n'),
    );
    const wallet = await onchainWallet(workspaceId, MY_WALLET);
    (sync as unknown as { readChain: () => Promise<unknown> }).readChain = async () => ({
      balances: [{ asset: 'ETH', amount: '0.49' }],
      transfers: [{ ...ARRIVAL, hash: '0xfriend', amount: '0.49' }],
    });

    await sync.syncWallet(wallet);

    const [friend] = await txRepo.find({ where: { workspaceId, cryptoTxHash: '0xfriend' } });
    expect(friend.transferPairId).toBeNull();
    (sync as unknown as { readChain: () => Promise<unknown> }).readChain = async () => ({
      balances: [{ asset: 'ETH', amount: '1' }],
      transfers: [ARRIVAL],
    });
  });

  it('reads a send to another own wallet as a move, gas still a disposal, with no rows rewritten', async () => {
    // Stored before wallet B was connected, and never marked: existing data.
    const { workspaceId } = await newWorkspace();
    const walletA = await onchainWallet(workspaceId, MY_WALLET);
    const walletB = await onchainWallet(workspaceId, `0x${'2'.repeat(40)}`);
    await walletRepo.update(walletB.id, { balances: [{ asset: 'ETH', amount: '1' }] });
    const row = (fields: Partial<Transaction>) =>
      txRepo.save(
        txRepo.create({
          workspaceId,
          cryptoWalletId: walletA.id,
          cryptoAsset: 'ETH',
          cryptoLeg: 'value',
          counterpartyName: 'Ethereum address',
          paymentPurpose: 'Sent ETH',
          currency: 'USD',
          isVerified: true,
          ...fields,
        }),
      );
    await row({
      cryptoTxHash: '0xbuy',
      cryptoAmount: '1.001',
      counterpartyAccount: KRAKEN_HOT_WALLET,
      transactionDate: new Date('2026-03-02'),
      transactionType: TransactionType.INCOME,
      amount: 1001,
    });
    await row({
      cryptoTxHash: '0xsend',
      cryptoAmount: '1',
      cryptoFeeAmount: '0.001',
      cryptoFeeAsset: 'ETH',
      cryptoFeeFiat: 3,
      counterpartyAccount: walletB.address,
      transactionDate: new Date('2026-06-01'),
      transactionType: TransactionType.EXPENSE,
      amount: 3003,
    });

    const { holdings: held } = await holdings.getHoldings(workspaceId, 'USD');
    const { disposals } = await holdings.realizedGains(workspaceId);

    // B holds the coin at what A paid for it; the only thing sold is the gas.
    expect(held.find(holding => holding.asset === 'ETH')).toMatchObject({
      cost: BOUGHT_AT,
      basisIncomplete: false,
    });
    expect(disposals).toHaveLength(1);
    expect(disposals[0]).toMatchObject({ amount: 0.001, proceeds: 3, cost: 1 });
  });

  describe('marking sends when a wallet is connected', () => {
    it('marks only rows on the new wallet\'s chain, and one collision does not block the rest', async () => {
      const { workspaceId } = await newWorkspace();
      const target = `0x${'3'.repeat(40)}`;
      const onEthereum = await onchainWallet(workspaceId, MY_WALLET, 1);
      const onPolygon = await onchainWallet(workspaceId, MY_WALLET, 137);
      const send = (walletId: string, hash: string, leg: 'value' | 'move') =>
        txRepo.save(
          txRepo.create({
            workspaceId,
            cryptoWalletId: walletId,
            cryptoAsset: 'ETH',
            cryptoAmount: '0.1',
            cryptoTxHash: hash,
            cryptoLeg: leg,
            counterpartyAccount: target,
            counterpartyName: 'Ethereum address',
          paymentPurpose: 'Sent ETH',
            transactionDate: new Date('2026-06-01'),
            transactionType: TransactionType.EXPENSE,
            amount: 300,
            currency: 'USD',
            isVerified: true,
          }),
        );
      const plain = await send(onEthereum.id, '0xplain', 'value');
      // Marked once, the wallet removed and the send read again: a value twin.
      await send(onEthereum.id, '0xtwice', 'move');
      const twin = await send(onEthereum.id, '0xtwice', 'value');
      const otherChain = await send(onPolygon.id, '0xpolygon', 'value');

      // Connected on Ethereum; written straight in so the test controls the call.
      const subscriber = new CryptoOwnMovesSubscriber(dataSource);
      dataSource.subscribers.splice(dataSource.subscribers.indexOf(subscriber), 1);
      const [connected] = await dataSource.query(
        `INSERT INTO crypto_wallets (workspace_id, address, chain_id, kind, label)
         VALUES ($1, $2, 1, $3, 'New') RETURNING id`,
        [workspaceId, target, CryptoWalletKind.ONCHAIN],
      );
      await subscriber.markMoves(workspaceId, connected.id, [target], 1);

      const legOf = async (id: string) => (await txRepo.findOneByOrFail({ id })).cryptoLeg;
      expect(await legOf(plain.id)).toBe('move');
      expect(await legOf(twin.id)).toBe('value');
      expect(await legOf(otherChain.id)).toBe('value');
    });
  });

  describe('addresses derived from a Bitcoin extended key (#695)', () => {
    // BIP-84 test vector account key ("abandon … about"), published, nobody's money.
    const ZPUB =
      'zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs';
    const SINGLE = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';
    const derived = (index: number) => deriveAddresses(ZPUB, { chain: 0, from: index, count: 1 })[0];

    const btcWallet = (workspaceId: string, address: string) =>
      walletRepo.save(
        walletRepo.create({
          workspaceId,
          address,
          chainId: BITCOIN_CHAIN_ID,
          label: 'Mine',
          balances: [],
        }),
      );

    async function scenario(counterparty: string, extendedFirst: boolean) {
      const { workspaceId } = await newWorkspace();
      let single: CryptoWallet;
      if (extendedFirst) {
        await btcWallet(workspaceId, ZPUB);
        single = await btcWallet(workspaceId, SINGLE);
      } else {
        single = await btcWallet(workspaceId, SINGLE);
      }
      const row = (fields: Partial<Transaction>) =>
        txRepo.save(
          txRepo.create({
            workspaceId,
            cryptoWalletId: single.id,
            cryptoAsset: 'BTC',
            cryptoLeg: 'value',
            counterpartyName: 'Bitcoin address',
            paymentPurpose: 'Sent BTC',
            currency: 'USD',
            isVerified: true,
            ...fields,
          }),
        );
      await row({
        cryptoTxHash: 'buy',
        cryptoAmount: '1',
        counterpartyAccount: 'bc1qexchangeexample0000000000000000000000',
        transactionDate: new Date('2026-03-02'),
        transactionType: TransactionType.INCOME,
        amount: 1000,
      });
      const send = await row({
        cryptoTxHash: 'send',
        cryptoAmount: '1',
        counterpartyAccount: counterparty,
        transactionDate: new Date('2026-06-01'),
        transactionType: TransactionType.EXPENSE,
        amount: 3000,
      });
      if (!extendedFirst) await btcWallet(workspaceId, ZPUB);
      return { workspaceId, send };
    }

    it('a send to an address derived from the key is a move, not a sale', async () => {
      const { workspaceId } = await scenario(derived(7), true);
      const { disposals } = await holdings.realizedGains(workspaceId);
      expect(disposals).toHaveLength(0);
    });

    it('marks the earlier send when the key is connected after it', async () => {
      const subscriber = new CryptoOwnMovesSubscriber(dataSource);
      try {
        const { send } = await scenario(derived(7), false);
        // The subscriber runs after the insert, outside the test's await.
        await vi.waitFor(async () =>
          expect((await txRepo.findOneByOrFail({ id: send.id })).cryptoLeg).toBe('move'),
        );
      } finally {
        dataSource.subscribers.splice(dataSource.subscribers.indexOf(subscriber), 1);
      }
    });

    it('does not take an address past the window for its own', async () => {
      const { workspaceId, send } = await scenario(derived(OWN_ADDRESS_WINDOW), true);
      const { disposals } = await holdings.realizedGains(workspaceId);
      expect(disposals).toHaveLength(1);
      expect((await txRepo.findOneByOrFail({ id: send.id })).cryptoLeg).toBe('value');
    });

    it('leaves a send to a stranger a sale when no key is connected', async () => {
      const { workspaceId } = await scenario(SINGLE.replace('qar', 'qxx'), true);
      expect((await holdings.realizedGains(workspaceId)).disposals).toHaveLength(1);
    });
  });
});
