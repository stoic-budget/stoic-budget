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
import {
  Category,
  CategoryType,
  CryptoWallet,
  Payee,
  Transaction,
  User,
  Workspace,
} from '../../src/entities';
import { payeeKeyOf } from '../../src/common/utils/payee-key.util';
import { KeyCryptoPayeesByAddress1796251000000 } from '../../src/migrations/1796251000000-KeyCryptoPayeesByAddress';
import { CryptoAddressNamesService } from '../../src/modules/crypto/crypto-address-names.service';
import { CryptoNamedTransfersListener } from '../../src/modules/crypto/crypto-named-transfers.listener';
import { CryptoSyncService } from '../../src/modules/crypto/crypto-sync.service';
import { cloneForSplit } from '../../src/modules/transactions/helpers/transaction-split-clone';
import { PayeeEditsService } from '../../src/modules/payees/payee-edits.service';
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
    names = new CryptoAddressNamesService(dataSource, audit, classification as never, tax);
  });

  const audit = { createEvent: vi.fn().mockResolvedValue(undefined) } as never;
  const tax = { reassess: vi.fn().mockResolvedValue(0) } as never;
  /** The payee's pin, the part of `categoryForPayee` these cases need. */
  const classification = {
    categoriesForPayees: async (workspaceId: string, ids: readonly string[]) => {
      const pinned: Array<{ id: string; category_id: string }> = await dataSource.query(
        `SELECT id, category_id FROM payees
          WHERE workspace_id = $1 AND id = ANY($2::uuid[]) AND mode = 'always'`,
        [workspaceId, ids],
      );
      return new Map(
        pinned.map(payee => [
          payee.id,
          { categoryId: payee.category_id, source: 'payee', reason: 'pinned' },
        ]),
      );
    },
  };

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

    const named = await names.name(workspaceId, 'user-1', null, real.id, '  Cold Storage ');
    expect(named.name).toBe('Cold Storage');

    await sync(wallet, [transfer(REAL), transfer(LOOK_ALIKE, 'in')]);
    const realRows = await rowsTo(workspaceId, REAL);
    expect(realRows).toHaveLength(2);
    expect(realRows.map(row => row.payeeId)).toEqual([named.payeeId, named.payeeId]);
    const lookAlikeRows = await rowsTo(workspaceId, LOOK_ALIKE);
    expect(lookAlikeRows).toHaveLength(2);
    expect(lookAlikeRows.map(row => row.payeeId)).toEqual([null, null]);

    // Naming the look-alike too gives it a payee of its own.
    const other = await names.name(workspaceId, 'user-1', null, lookAlikeRows[0].id, 'Unknown sender');
    expect(other.payeeId).not.toBe(named.payeeId);
  });

  it('keeps the name when a row is saved again, and leaves a payee picked by hand', async () => {
    const { workspaceId, wallet } = await walletWith();
    await sync(wallet, [transfer(REAL), transfer(REAL)]);
    const [first, second] = await rowsTo(workspaceId, REAL);
    const named = await names.name(workspaceId, 'user-1', null, first.id, 'Cold Storage');

    const loaded = await txRepo.findOneByOrFail({ id: first.id });
    loaded.counterpartyName = 'Corrected descriptor';
    await txRepo.save(loaded);
    expect(await txRepo.findOneByOrFail({ id: first.id })).toMatchObject({
      payeeId: named.payeeId,
      payeeKey: keyOf(REAL),
    });

    const picked = await dataSource.getRepository(Payee).save({ workspaceId, name: 'Member One' });
    await txRepo.update(second.id, { payeeId: picked.id, payeeSource: 'manual' });
    await names.name(workspaceId, 'user-1', null, first.id, 'Cold Wallet');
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
    await expect(names.name(stranger.workspaceId, 'user-2', null, row.id, 'Mine now')).rejects.toThrow();
  });

  it('refuses another member\'s private transfer, as if it were not there', async () => {
    const { workspaceId, wallet } = await walletWith();
    await sync(wallet, [transfer(REAL)]);
    const [row] = await rowsTo(workspaceId, REAL);
    await dataSource.query('UPDATE transactions SET is_private = true WHERE id = $1', [row.id]);
    await expect(
      names.name(workspaceId, 'user-2', '00000000-0000-4000-8000-000000000002', row.id, 'Mine now'),
    ).rejects.toThrow();
    expect((await txRepo.findOneByOrFail({ id: row.id })).payeeId).toBeNull();
  });

  it('files transfers to a named address under the payee\'s pinned category, past and synced later', async () => {
    const { workspaceId, wallet } = await walletWith();
    const category = await dataSource
      .getRepository(Category)
      .save({ workspaceId, name: 'Savings', type: CategoryType.EXPENSE });
    await dataSource
      .getRepository(Payee)
      .save({ workspaceId, name: 'Cold Storage', mode: 'always' as never, categoryId: category.id });
    await sync(wallet, [transfer(REAL)]);
    const [past] = await rowsTo(workspaceId, REAL);

    await names.name(workspaceId, 'user-1', null, past.id, 'cold storage');
    expect((await txRepo.findOneByOrFail({ id: past.id })).categoryId).toBe(category.id);

    await sync(wallet, [transfer(REAL), transfer(LOOK_ALIKE, 'in')]);
    const fresh = (await txRepo.find({ where: { workspaceId } })).filter(row => row.id !== past.id);
    await new CryptoNamedTransfersListener(dataSource, classification as never, tax).onImported({
      workspaceId,
      source: 'crypto_sync',
      transactionIds: fresh.map(row => row.id),
    });
    const byAddress = new Map(
      (await txRepo.find({ where: { workspaceId } })).map(row => [row.id, row]),
    );
    for (const row of fresh) {
      const expected = row.counterpartyAccount === REAL ? category.id : null;
      expect(byAddress.get(row.id)?.categoryId ?? null).toBe(expected);
    }
  });

  it('"this name is somebody else" leaves the address unnamed, not on its look-alike\'s payee', async () => {
    const { workspaceId, wallet } = await walletWith();
    await sync(wallet, [transfer(REAL), transfer(LOOK_ALIKE, 'in')]);
    const [real] = await rowsTo(workspaceId, REAL);
    const [lookAlike] = await rowsTo(workspaceId, LOOK_ALIKE);
    const realName = await names.name(workspaceId, 'user-1', null, real.id, 'Cold Storage');
    const fakeName = await names.name(workspaceId, 'user-1', null, lookAlike.id, 'Spam');

    const edits = new PayeeEditsService(dataSource.getRepository(Payee), dataSource, audit, tax);
    await edits.splitAlias(workspaceId, 'user-1', realName.payeeId, keyOf(REAL));
    await edits.splitAlias(workspaceId, 'user-1', fakeName.payeeId, keyOf(LOOK_ALIKE));

    expect((await txRepo.findOneByOrFail({ id: real.id })).payeeId).toBeNull();
    expect((await txRepo.findOneByOrFail({ id: lookAlike.id })).payeeId).toBeNull();
    const aliases = await dataSource.query(
      'SELECT payee_key FROM payee_aliases WHERE workspace_id = $1',
      [workspaceId],
    );
    expect(aliases).toEqual([]);
  });

  it('a split part keeps its transfer\'s address, never the shortened form', async () => {
    const { workspaceId, wallet } = await walletWith();
    await sync(wallet, [transfer(REAL), transfer(LOOK_ALIKE, 'in')]);
    const [real] = await rowsTo(workspaceId, REAL);
    const [lookAlike] = await rowsTo(workspaceId, LOOK_ALIKE);
    const realName = await names.name(workspaceId, 'user-1', null, real.id, 'Cold Storage');

    // What split() saves for each new part.
    const part = async (id: string) => {
      const source = await txRepo.findOneByOrFail({ id });
      return txRepo.save(txRepo.create({ ...cloneForSplit(source), amount: 1, debit: 1 }));
    };
    const realPart = await part(real.id);
    const lookAlikePart = await part(lookAlike.id);

    expect(realPart).toMatchObject({ payeeKey: keyOf(REAL), payeeId: realName.payeeId });
    expect(lookAlikePart).toMatchObject({ payeeKey: keyOf(LOOK_ALIKE), payeeId: null });
  });

  it('"this name is somebody else" on a lone split part leaves it unnamed', async () => {
    const { workspaceId, wallet } = await walletWith();
    await sync(wallet, [transfer(REAL)]);
    const [real] = await rowsTo(workspaceId, REAL);
    const named = await names.name(workspaceId, 'user-1', null, real.id, 'Cold Storage');
    const source = await txRepo.findOneByOrFail({ id: real.id });
    const part = await txRepo.save(txRepo.create({ ...cloneForSplit(source), amount: 1, debit: 1 }));
    await txRepo.delete({ id: real.id });

    const edits = new PayeeEditsService(dataSource.getRepository(Payee), dataSource, audit, tax);
    await edits.splitAlias(workspaceId, 'user-1', named.payeeId, keyOf(REAL));

    expect((await txRepo.findOneByOrFail({ id: part.id })).payeeId).toBeNull();
    expect(await dataSource.getRepository(Payee).findOneBy({ workspaceId, name: '0xabcd…1234' })).toBeNull();
  });

  it('renaming an address that joined an existing payee leaves that payee\'s name alone', async () => {
    const { workspaceId, wallet } = await walletWith();
    const exchange = await dataSource
      .getRepository(Payee)
      .save({ workspaceId, name: 'Example Exchange' });
    await dataSource.query(
      'INSERT INTO payee_aliases (workspace_id, payee_key, payee_id) VALUES ($1, $2, $3)',
      [workspaceId, 'example exchange', exchange.id],
    );
    await sync(wallet, [transfer(OTHER)]);
    const [row] = await rowsTo(workspaceId, OTHER);

    expect((await names.name(workspaceId, 'user-1', null, row.id, 'Example Exchange')).payeeId).toBe(
      exchange.id,
    );
    const renamed = await names.name(workspaceId, 'user-1', null, row.id, 'My Vault');

    expect(renamed.payeeId).not.toBe(exchange.id);
    expect((await dataSource.getRepository(Payee).findOneByOrFail({ id: exchange.id })).name).toBe(
      'Example Exchange',
    );
  });

  describe('the migration from the old keys', () => {
    async function oldRow(
      workspaceId: string,
      walletId: string,
      address: string,
      payeeId: string | null,
      options: { payeeSource?: 'manual'; network?: string } = {},
    ): Promise<string> {
      const [row] = await dataSource.query(
        `INSERT INTO transactions (workspace_id, crypto_wallet_id, crypto_asset, crypto_amount,
           transaction_date, counterparty_name, counterparty_account, counterparty_bank,
           payment_purpose, amount, debit, currency, transaction_type, payee_key, payee_id,
           payee_source, is_verified)
         VALUES ($1, $2, 'ETH', '0.5', now(), $3, $4, $5, 'Sent 0.5 ETH', 500, 500,
           'USD', 'expense', NULL, $6, $7, true)
         RETURNING id`,
        [
          workspaceId,
          walletId,
          `${address.slice(0, 6)}…${address.slice(-4)}`,
          address,
          options.network ?? 'Ethereum',
          payeeId,
          options.payeeSource ?? null,
        ],
      );
      return row.id;
    }

    async function migrate(): Promise<void> {
      const runner = dataSource.createQueryRunner();
      await runner.startTransaction();
      await new KeyCryptoPayeesByAddress1796251000000().up(runner);
      await runner.commitTransaction();
      await runner.release();
    }

    const DEPOSIT = '0x6666666666666666666666666666666666666666';
    const SECOND = '0x7777777777777777777777777777777777777777';
    const row = (id: string) => txRepo.findOneByOrFail({ id });

    it('keeps what the user made their own, and never for a look-alike', async () => {
      const { workspaceId, wallet } = await walletWith();
      const payees = dataSource.getRepository(Payee);
      // The old fragment payee, shared by the address and its look-alike; nobody touched it.
      const fragment = await payees.save({ workspaceId, name: '0xabcd…1234' });
      // The same, renamed by the user: still a look-alike pair, so neither keeps it.
      const ledger = await payees.save({ workspaceId, name: 'My Ledger' });
      // Renamed by the user, one address, one sibling row that had no payee.
      const renamed = await payees.save({ workspaceId, name: 'Exchange deposit' });
      // The old purpose payee, given a mode by the user, over two unrelated addresses: one old
      // key for both, so neither keeps it.
      const purpose = await payees.save({ workspaceId, name: 'Sent 0.5 ETH', mode: 'never' as never });
      const picked = await payees.save({ workspaceId, name: 'Member One' });

      const realRow = await oldRow(workspaceId, wallet.id, REAL, fragment.id);
      const lookAlikeRow = await oldRow(workspaceId, wallet.id, LOOK_ALIKE, fragment.id);
      const ledgerRows = [
        await oldRow(workspaceId, wallet.id, REAL, ledger.id),
        await oldRow(workspaceId, wallet.id, LOOK_ALIKE, ledger.id),
      ];
      const depositRow = await oldRow(workspaceId, wallet.id, DEPOSIT, renamed.id);
      const siblingRow = await oldRow(workspaceId, wallet.id, DEPOSIT, null);
      const purposeRows = [
        await oldRow(workspaceId, wallet.id, OTHER, purpose.id),
        await oldRow(workspaceId, wallet.id, SECOND, purpose.id),
      ];
      const pickedRow = await oldRow(workspaceId, wallet.id, OTHER, picked.id, {
        payeeSource: 'manual',
      });

      await migrate();

      // The look-alike pair: neither keeps a payee, the untouched one is gone, the renamed one stays.
      for (const id of [realRow, lookAlikeRow, ...ledgerRows]) {
        expect((await row(id)).payeeId).toBeNull();
      }
      expect(await row(realRow)).toMatchObject({ payeeKey: keyOf(REAL) });
      expect(await row(lookAlikeRow)).toMatchObject({ payeeKey: keyOf(LOOK_ALIKE) });
      expect(await payees.findOneBy({ id: fragment.id })).toBeNull();
      expect(await payees.findOneBy({ id: ledger.id })).not.toBeNull();

      expect((await row(depositRow)).payeeId).toBe(renamed.id);
      expect((await row(siblingRow)).payeeId).toBe(renamed.id);
      for (const id of purposeRows) {
        expect((await row(id)).payeeId).toBeNull();
      }
      expect(await payees.findOneBy({ id: purpose.id })).not.toBeNull();
      expect((await row(pickedRow)).payeeId).toBe(picked.id);

      // The kept name follows the address into the next sync.
      await sync(wallet, [transfer(DEPOSIT)]);
      const deposits = await rowsTo(workspaceId, DEPOSIT);
      expect(deposits.map(deposit => deposit.payeeId)).toEqual([renamed.id, renamed.id, renamed.id]);
    });

    it('keeps a renamed payee on one address seen on two networks, and next to bank rows', async () => {
      const { workspaceId, wallet } = await walletWith();
      const payees = dataSource.getRepository(Payee);
      const vault = await payees.save({ workspaceId, name: 'Vault' });
      const exchange = await payees.save({ workspaceId, name: 'Example Exchange' });
      const onEthereum = await oldRow(workspaceId, wallet.id, DEPOSIT, vault.id);
      const onPolygon = await oldRow(workspaceId, wallet.id, DEPOSIT, vault.id, { network: 'Polygon' });
      const toExchange = await oldRow(workspaceId, wallet.id, SECOND, exchange.id);
      const [bankRow] = await dataSource.query(
        `INSERT INTO transactions (workspace_id, transaction_date, counterparty_name, payment_purpose,
           amount, debit, currency, transaction_type, payee_key, payee_id, is_verified)
         VALUES ($1, now(), 'EXAMPLE EXCHANGE', 'Top-up', 50, 50, 'USD', 'expense',
           'example exchange', $2, true)
         RETURNING id`,
        [workspaceId, exchange.id],
      );

      await migrate();

      expect((await row(onEthereum)).payeeId).toBe(vault.id);
      expect((await row(onPolygon)).payeeId).toBe(vault.id);
      expect((await row(toExchange)).payeeId).toBe(exchange.id);
      expect((await row(bankRow.id)).payeeId).toBe(exchange.id);
    });

    it('keeps an untouched payee a rule still sets, and renames a kept payee in place', async () => {
      const { workspaceId, wallet } = await walletWith();
      const payees = dataSource.getRepository(Payee);
      const ruled = await payees.save({ workspaceId, name: '0x7777…7777' });
      await oldRow(workspaceId, wallet.id, SECOND, ruled.id);
      const users = dataSource.getRepository(User);
      const user = await users.save(
        users.create({
          email: `member-${ruled.id}@example.com`,
          passwordHash: 'x',
          name: 'Member One',
          workspaceId,
        }),
      );
      await dataSource.query(
        `INSERT INTO categorization_rules (user_id, workspace_id, name, conditions, result, priority, is_active)
         VALUES ($1, $2, 'Sets a payee', '[]'::jsonb, $3::jsonb, 1, true)`,
        [user.id, workspaceId, JSON.stringify({ payeeId: ruled.id })],
      );
      const kept = await payees.save({ workspaceId, name: 'Exchange deposit' });
      const depositRow = await oldRow(workspaceId, wallet.id, DEPOSIT, kept.id);
      // The descriptor alias the old key left behind.
      const oldKey = payeeKeyOf({ counterpartyName: '0x6666…6666', paymentPurpose: 'Sent 0.5 ETH' });
      await dataSource.query(
        'INSERT INTO payee_aliases (workspace_id, payee_key, payee_id) VALUES ($1, $2, $3)',
        [workspaceId, oldKey, kept.id],
      );

      await migrate();

      expect(await payees.findOneBy({ id: ruled.id })).not.toBeNull();
      const left = await dataSource.query('SELECT 1 FROM payee_aliases WHERE payee_key = $1', [oldKey]);
      expect(left).toEqual([]);
      const renamed = await names.name(workspaceId, 'user-1', null, depositRow, 'Exchange hot wallet');
      expect(renamed.payeeId).toBe(kept.id);
      expect((await payees.findOneByOrFail({ id: kept.id })).name).toBe('Exchange hot wallet');
    });

    it('never names a look-alike after a renamed payee that held both', async () => {
      const { workspaceId, wallet } = await walletWith();
      const payees = dataSource.getRepository(Payee);
      const ledger = await payees.save({ workspaceId, name: 'My Ledger' });
      const realRow = await oldRow(workspaceId, wallet.id, REAL, ledger.id);
      const lookAlikeRow = await oldRow(workspaceId, wallet.id, LOOK_ALIKE, ledger.id);

      await migrate();

      expect((await row(realRow)).payeeId).toBeNull();
      expect((await row(lookAlikeRow)).payeeId).toBeNull();
    });

    it('never keeps a payee on two addresses that only the old key confused', async () => {
      const { workspaceId, wallet } = await walletWith();
      // Same first six characters, different last four: the old key dropped the digits.
      const sameStart = '0xabcdef9999999999999999999999999999995678';
      const renamed = await dataSource.getRepository(Payee).save({ workspaceId, name: 'Member One' });
      const realRow = await oldRow(workspaceId, wallet.id, REAL, renamed.id);
      const otherRow = await oldRow(workspaceId, wallet.id, sameStart, renamed.id);

      await migrate();

      expect((await row(realRow)).payeeId).toBeNull();
      expect((await row(otherRow)).payeeId).toBeNull();
    });

    it('keys the parts of a transfer split before the upgrade by its address', async () => {
      const { workspaceId, wallet } = await walletWith();
      const fragment = await dataSource.getRepository(Payee).save({ workspaceId, name: '0xabcd…1234' });
      const part = async (address: string) => {
        const whole = await oldRow(workspaceId, wallet.id, address, fragment.id);
        const [{ id }] = await dataSource.query(
          `WITH s AS (UPDATE transactions SET split_group_id = gen_random_uuid() WHERE id = $1
                      RETURNING *)
           INSERT INTO transactions (workspace_id, crypto_asset, crypto_amount, transaction_date,
             counterparty_name, counterparty_account, counterparty_bank, payment_purpose, amount,
             debit, currency, transaction_type, payee_id, split_group_id, is_verified)
           SELECT workspace_id, crypto_asset, crypto_amount, transaction_date, counterparty_name,
             counterparty_account, counterparty_bank, payment_purpose, 1, 1, currency,
             transaction_type, payee_id, split_group_id, true FROM s
           RETURNING id`,
          [whole],
        );
        return id as string;
      };
      const realPart = await part(REAL);
      const lookAlikePart = await part(LOOK_ALIKE);

      await migrate();

      expect(await row(realPart)).toMatchObject({ payeeKey: keyOf(REAL), payeeId: null });
      expect(await row(lookAlikePart)).toMatchObject({ payeeKey: keyOf(LOOK_ALIKE), payeeId: null });
      expect(await dataSource.getRepository(Payee).findOneBy({ id: fragment.id })).toBeNull();
    });

    it('keeps an address payee with tax details or a category picked by hand', async () => {
      const { workspaceId, wallet } = await walletWith();
      const payees = dataSource.getRepository(Payee);
      const taxed = await payees.save({ workspaceId, name: '0x6666…6666', countryCode: 'DE', vatId: 'DE000000000' });
      const learned = await payees.save({ workspaceId, name: '0x7777…7777' });
      const taxedRow = await oldRow(workspaceId, wallet.id, DEPOSIT, taxed.id);
      const learnedRow = await oldRow(workspaceId, wallet.id, SECOND, learned.id);
      const category = await dataSource
        .getRepository(Category)
        .save({ workspaceId, name: 'Savings', type: CategoryType.EXPENSE });
      await dataSource.query(
        `UPDATE transactions SET category_id = $2, category_source = 'manual' WHERE id = $1`,
        [learnedRow, category.id],
      );

      await migrate();

      expect((await row(taxedRow)).payeeId).toBe(taxed.id);
      expect((await row(learnedRow)).payeeId).toBe(learned.id);
    });

    it('does not rename a payee a bank descriptor still points at', async () => {
      const { workspaceId, wallet } = await walletWith();
      const payees = dataSource.getRepository(Payee);
      const exchange = await payees.save({ workspaceId, name: 'Example Exchange' });
      const depositRow = await oldRow(workspaceId, wallet.id, DEPOSIT, exchange.id);
      await dataSource.query(
        'INSERT INTO payee_aliases (workspace_id, payee_key, payee_id) VALUES ($1, $2, $3)',
        [workspaceId, 'example exchange', exchange.id],
      );

      await migrate();
      const named = await names.name(workspaceId, 'user-1', null, depositRow, 'My cold wallet');

      expect(named.payeeId).not.toBe(exchange.id);
      expect((await payees.findOneByOrFail({ id: exchange.id })).name).toBe('Example Exchange');
      expect((await row(depositRow)).payeeId).toBe(named.payeeId);
    });
  });
});
