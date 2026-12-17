/**
 * Integration test — a name given to a crypto address belongs to that whole
 * address on that network, never to a look-alike (address poisoning).
 *
 * Real tables, the real payee subscriber and the real migration; the chain and
 * the prices are stubbed. Invented addresses: the look-alike shares the first
 * six and the last four characters of the real one.
 */
import { Client } from 'pg';
import { DataSource, type Repository } from 'typeorm';

import * as entityIndex from '../../src/entities';
import { CryptoWallet, Payee, Transaction, Workspace } from '../../src/entities';
import { KeyCryptoPayeesByAddress1796251000000 } from '../../src/migrations/1796251000000-KeyCryptoPayeesByAddress';
import { CryptoAddressNamesService } from '../../src/modules/crypto/crypto-address-names.service';
import { CryptoSyncService } from '../../src/modules/crypto/crypto-sync.service';
import type { ChainTransfer } from '../../src/modules/crypto/crypto-transfer.mapper';
import { TransactionPayeeSubscriber } from '../../src/modules/payees/transaction-payee.subscriber';

const BASE_URL = process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_crypto_address_names_${process.pid}`;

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

const MY_WALLET = '0x1111111111111111111111111111111111111111';
const REAL = '0xabcdef3333333333333333333333333333aa1234';
const LOOK_ALIKE = '0xabcdef4444444444444444444444444444bb1234';
const OTHER = '0x5555555555555555555555555555555555555555';
const keyOf = (address: string) => `crypto:ethereum:${address}`;

let hashes = 0;
const transfer = (counterparty: string, direction: 'in' | 'out' = 'out'): ChainTransfer => ({
  hash: `0x${(++hashes).toString(16).padStart(64, '0')}`,
  timestamp: Date.parse('2026-06-01T12:00:00Z') / 1000 + hashes,
  asset: 'ETH',
  amount: '0.5',
  direction,
  counterparty,
});

describe('crypto address names (real Postgres)', () => {
  vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

  let dataSource: DataSource;
  let txRepo: Repository<Transaction>;
  let walletRepo: Repository<CryptoWallet>;
  let names: CryptoAddressNamesService;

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
    new TransactionPayeeSubscriber(dataSource);
    txRepo = dataSource.getRepository(Transaction);
    walletRepo = dataSource.getRepository(CryptoWallet);
    names = new CryptoAddressNamesService(dataSource, {
      createEvent: vi.fn().mockResolvedValue(undefined),
    } as never);
  });

  afterAll(async () => {
    await dataSource?.destroy();
    const admin = new Client({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  });

  async function walletWith(): Promise<{ workspaceId: string; wallet: CryptoWallet }> {
    const workspaceId = (
      await dataSource.getRepository(Workspace).save({ name: 'Address names', currency: 'USD' })
    ).id;
    const wallet = await walletRepo.save(
      walletRepo.create({ workspaceId, address: MY_WALLET, chainId: 1, label: 'Mine', balances: [] }),
    );
    return { workspaceId, wallet };
  }

  async function sync(wallet: CryptoWallet, transfers: ChainTransfer[]): Promise<void> {
    const sync = new CryptoSyncService(
      walletRepo,
      txRepo,
      dataSource.getRepository(Workspace),
      {
        getUsdPrice: vi.fn(async () => 1000),
        getCurrentUsdQuotes: vi.fn(async () => ({})),
        primeHistoricalPrices: vi.fn().mockResolvedValue(undefined),
        neverPriced: vi.fn(() => false),
      } as never,
      { getRateOrNull: vi.fn(async () => 1) } as never,
      {} as never,
      {} as never,
      {} as never,
      { detectAndApply: vi.fn().mockResolvedValue({ found: 0, paired: 0 }) } as never,
      { writePortfolioSnapshot: vi.fn().mockResolvedValue(undefined) } as never,
    );
    (sync as unknown as { readChain: () => Promise<unknown> }).readChain = async () => ({
      balances: [],
      transfers,
    });
    await sync.syncWallet(wallet);
  }

  const rowsTo = (workspaceId: string, address: string) =>
    txRepo.find({ where: { workspaceId, counterpartyAccount: address } });

  it('keys each transfer by its whole address and makes no payee until one is named', async () => {
    const { workspaceId, wallet } = await walletWith();
    await sync(wallet, [transfer(REAL), transfer(LOOK_ALIKE, 'in')]);

    const [real] = await rowsTo(workspaceId, REAL);
    const [lookAlike] = await rowsTo(workspaceId, LOOK_ALIKE);
    expect(real.counterpartyName).toBe(lookAlike.counterpartyName);
    expect(real).toMatchObject({ payeeKey: keyOf(REAL), payeeId: null });
    expect(lookAlike).toMatchObject({ payeeKey: keyOf(LOOK_ALIKE), payeeId: null });
    expect(await dataSource.getRepository(Payee).countBy({ workspaceId })).toBe(0);
  });

  it('gives the name to the real address only, before and after the next sync', async () => {
    const { workspaceId, wallet } = await walletWith();
    await sync(wallet, [transfer(REAL), transfer(LOOK_ALIKE, 'in')]);
    const [real] = await rowsTo(workspaceId, REAL);

    const named = await names.name(workspaceId, 'user-1', real.id, '  Cold Storage ');
    expect(named.name).toBe('Cold Storage');

    await sync(wallet, [transfer(REAL), transfer(LOOK_ALIKE, 'in')]);
    const realRows = await rowsTo(workspaceId, REAL);
    expect(realRows).toHaveLength(2);
    expect(realRows.map(row => row.payeeId)).toEqual([named.payeeId, named.payeeId]);
    const lookAlikeRows = await rowsTo(workspaceId, LOOK_ALIKE);
    expect(lookAlikeRows).toHaveLength(2);
    expect(lookAlikeRows.map(row => row.payeeId)).toEqual([null, null]);

    // Naming the look-alike too gives it a payee of its own.
    const other = await names.name(workspaceId, 'user-1', lookAlikeRows[0].id, 'Unknown sender');
    expect(other.payeeId).not.toBe(named.payeeId);
  });

  it('keeps the name when a row is saved again, and leaves a payee picked by hand', async () => {
    const { workspaceId, wallet } = await walletWith();
    await sync(wallet, [transfer(REAL), transfer(REAL)]);
    const [first, second] = await rowsTo(workspaceId, REAL);
    const named = await names.name(workspaceId, 'user-1', first.id, 'Cold Storage');

    const loaded = await txRepo.findOneByOrFail({ id: first.id });
    loaded.counterpartyName = 'Corrected descriptor';
    await txRepo.save(loaded);
    expect(await txRepo.findOneByOrFail({ id: first.id })).toMatchObject({
      payeeId: named.payeeId,
      payeeKey: keyOf(REAL),
    });

    const picked = await dataSource.getRepository(Payee).save({ workspaceId, name: 'Member One' });
    await txRepo.update(second.id, { payeeId: picked.id, payeeSource: 'manual' });
    await names.name(workspaceId, 'user-1', first.id, 'Cold Wallet');
    expect((await txRepo.findOneByOrFail({ id: second.id })).payeeId).toBe(picked.id);
    // The address's own payee, used by nothing else, was renamed rather than duplicated.
    expect((await dataSource.getRepository(Payee).findOneByOrFail({ id: named.payeeId })).name).toBe(
      'Cold Wallet',
    );
  });

  it('refuses a transfer of another workspace', async () => {
    const { workspaceId, wallet } = await walletWith();
    await sync(wallet, [transfer(REAL)]);
    const [row] = await rowsTo(workspaceId, REAL);
    const stranger = await walletWith();
    await expect(names.name(stranger.workspaceId, 'user-2', row.id, 'Mine now')).rejects.toThrow();
  });

  describe('the migration from the old keys', () => {
    async function oldRow(
      workspaceId: string,
      walletId: string,
      address: string,
      payeeId: string | null,
      payeeSource: 'manual' | null = null,
    ): Promise<string> {
      const [row] = await dataSource.query(
        `INSERT INTO transactions (workspace_id, crypto_wallet_id, crypto_asset, crypto_amount,
           transaction_date, counterparty_name, counterparty_account, counterparty_bank,
           payment_purpose, amount, debit, currency, transaction_type, payee_key, payee_id,
           payee_source, is_verified)
         VALUES ($1, $2, 'ETH', '0.5', now(), $3, $4, 'Ethereum', 'Sent 0.5 ETH', 500, 500,
           'USD', 'expense', NULL, $5, $6, true)
         RETURNING id`,
        [
          workspaceId,
          walletId,
          `${address.slice(0, 6)}…${address.slice(-4)}`,
          address,
          payeeId,
          payeeSource,
        ],
      );
      return row.id;
    }

    it('keeps only what the user made their own for one address', async () => {
      const { workspaceId, wallet } = await walletWith();
      const payees = dataSource.getRepository(Payee);
      // The old fragment payee, shared by the address and its look-alike.
      const fragment = await payees.save({ workspaceId, name: '0xabcd…1234' });
      // Renamed by the user, and only ever this one address.
      const renamed = await payees.save({ workspaceId, name: 'Exchange deposit' });
      // The old purpose payee, given a mode by the user, over two addresses.
      const purpose = await payees.save({ workspaceId, name: 'Sent 0.5 ETH', mode: 'never' as never });
      const picked = await payees.save({ workspaceId, name: 'Member One' });
      const DEPOSIT = '0x6666666666666666666666666666666666666666';

      const realRow = await oldRow(workspaceId, wallet.id, REAL, fragment.id);
      const lookAlikeRow = await oldRow(workspaceId, wallet.id, LOOK_ALIKE, fragment.id);
      const depositRow = await oldRow(workspaceId, wallet.id, DEPOSIT, renamed.id);
      const purposeRows = [
        await oldRow(workspaceId, wallet.id, OTHER, purpose.id),
        await oldRow(workspaceId, wallet.id, MY_WALLET.replace('1111', '7777'), purpose.id),
      ];
      const pickedRow = await oldRow(workspaceId, wallet.id, OTHER, picked.id, 'manual');

      const runner = dataSource.createQueryRunner();
      await runner.startTransaction();
      await new KeyCryptoPayeesByAddress1796251000000().up(runner);
      await runner.commitTransaction();
      await runner.release();

      const row = (id: string) => txRepo.findOneByOrFail({ id });
      expect(await row(realRow)).toMatchObject({ payeeKey: keyOf(REAL), payeeId: null });
      expect(await row(lookAlikeRow)).toMatchObject({ payeeKey: keyOf(LOOK_ALIKE), payeeId: null });
      expect(await payees.findOneBy({ id: fragment.id })).toBeNull();
      expect(await row(depositRow)).toMatchObject({ payeeId: renamed.id });
      for (const id of purposeRows) {
        expect((await row(id)).payeeId).toBeNull();
      }
      expect(await payees.findOneBy({ id: purpose.id })).not.toBeNull();
      expect((await row(pickedRow)).payeeId).toBe(picked.id);

      // The kept name now follows the address into the next sync.
      await sync(wallet, [transfer(DEPOSIT)]);
      const deposits = await rowsTo(workspaceId, DEPOSIT);
      expect(deposits.map(deposit => deposit.payeeId)).toEqual([renamed.id, renamed.id]);
    });
  });
});
