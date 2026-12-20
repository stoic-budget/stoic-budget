/**
 * Integration test — "count every transfer to this address" on an address's
 * payee ticks its crypto rows, past and synced later, and only those: never a
 * look-alike address (address poisoning), a row set by hand, a private row, a
 * transfer leg or a row without an amount. Turning it off unticks only what it
 * ticked.
 *
 * Real tables, the real payee subscriber, every migration (with the trigger
 * that clears the tick on a pair); the chain and the prices are stubbed.
 * Invented addresses: the look-alike shares the first six and last four
 * characters of the real one.
 */
import { ConflictException } from '@nestjs/common';
import { Client } from 'pg';
import { DataSource, type Repository } from 'typeorm';

import * as entityIndex from '../../src/entities';
import { CryptoWallet, Payee, Transaction, Workspace } from '../../src/entities';
import { CryptoAddressNamesService } from '../../src/modules/crypto/crypto-address-names.service';
import { CryptoNamedTransfersListener } from '../../src/modules/crypto/crypto-named-transfers.listener';
import { CryptoSyncService } from '../../src/modules/crypto/crypto-sync.service';
import type { ChainTransfer } from '../../src/modules/crypto/crypto-transfer.mapper';
import { PayeeEditsService } from '../../src/modules/payees/payee-edits.service';
import { followPayeeFlags, setPayeeRows } from '../../src/modules/payees/payee-flow-rule';
import { PayeeFlowRuleService } from '../../src/modules/payees/payee-flow-rule.service';
import { mergeTruncatedPayees } from '../../src/modules/payees/payee-truncation';
import { PayeesService } from '../../src/modules/payees/payees.service';
import { TransactionPayeeSubscriber } from '../../src/modules/payees/transaction-payee.subscriber';

const BASE_URL = process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_crypto_address_flow_rule_${process.pid}`;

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

describe('count every transfer to a crypto address (real Postgres)', () => {
  vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

  let dataSource: DataSource;
  let txRepo: Repository<Transaction>;
  let walletRepo: Repository<CryptoWallet>;
  let names: CryptoAddressNamesService;
  let rule: PayeeFlowRuleService;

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
    rule = new PayeeFlowRuleService(dataSource, audit);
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
      await dataSource.getRepository(Workspace).save({ name: 'Address rule', currency: 'USD' })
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

  const flags = async (ids: string[]) =>
    Object.fromEntries(
      (await txRepo.find({ where: ids.map(id => ({ id })) })).map(row => [row.id, row.countsAsFlow]),
    );
  const newRowsAfter = async (workspaceId: string, known: Set<string>) =>
    (await txRepo.find({ where: { workspaceId } })).filter(row => !known.has(row.id));
  const mergingPayees = () =>
    new PayeesService(
      dataSource.getRepository(Payee),
      {} as never,
      txRepo,
      dataSource,
      {} as never,
      audit,
      tax,
      {} as never,
    );
  const listen = (workspaceId: string, transactionIds: string[]) =>
    new CryptoNamedTransfersListener(dataSource, classification as never, tax).onImported({
      workspaceId,
      source: 'crypto_sync',
      transactionIds,
    });

  it('ticks the address\'s past transfers, says how many first, and leaves rows it may not count', async () => {
    const { workspaceId, wallet } = await walletWith();
    await sync(wallet, [
      transfer(REAL),
      transfer(REAL),
      transfer(REAL),
      transfer(REAL),
      transfer(REAL),
      transfer(REAL),
      transfer(REAL),
      transfer(REAL),
      transfer(LOOK_ALIKE),
    ]);
    const [plain, byHandOff, byHandOn, swapLeg, unpriced, privateRow, leftOut, duplicate] =
      await rowsTo(workspaceId, REAL);
    const [lookAlike] = await rowsTo(workspaceId, LOOK_ALIKE);
    const named = await names.name(workspaceId, 'user-1', null, plain.id, 'Coffee Shop');
    // A person unticked one and ticked another by hand; the rest are not theirs to decide.
    await txRepo.update(byHandOff.id, { budgetsSetByHand: true });
    await txRepo.update(byHandOn.id, { budgetsSetByHand: true, countsAsFlow: true });
    await txRepo.update(swapLeg.id, { transferPairId: swapLeg.id });
    await txRepo.update(unpriced.id, { amount: null, debit: null });
    await txRepo.update(privateRow.id, { isPrivate: true });
    // A rule left it out of budgets, or it is a suspected duplicate: it counts nowhere.
    await txRepo.update(leftOut.id, { excludedFromBudgets: true });
    await txRepo.update(duplicate.id, { isDuplicate: true });

    expect(await rule.get(workspaceId, named.payeeId)).toEqual({
      countsAsFlow: false,
      isAddress: true,
      willChange: 1,
    });
    expect(await rule.set(workspaceId, 'user-1', named.payeeId, true)).toEqual({ updated: 1 });
    const all = [plain, byHandOff, byHandOn, swapLeg, unpriced, privateRow, leftOut, duplicate];
    expect(await flags([...all.map(row => row.id), lookAlike.id])).toEqual({
      [plain.id]: true,
      [byHandOff.id]: false,
      [byHandOn.id]: true,
      [swapLeg.id]: false,
      [unpriced.id]: false,
      [privateRow.id]: false,
      [leftOut.id]: false,
      [duplicate.id]: false,
      [lookAlike.id]: false,
    });
    expect(await rule.get(workspaceId, named.payeeId)).toMatchObject({ countsAsFlow: true, willChange: 1 });

    // Off: only what the rule ticked goes back; the tick a person gave stays.
    expect(await rule.set(workspaceId, 'user-1', named.payeeId, false)).toEqual({ updated: 1 });
    expect(await flags([plain.id, byHandOn.id])).toEqual({ [plain.id]: false, [byHandOn.id]: true });
    expect(await rule.set(workspaceId, 'user-1', named.payeeId, false)).toEqual({ updated: 0 });
  });

  it('ticks a transfer synced later to the address, never one to its look-alike', async () => {
    const { workspaceId, wallet } = await walletWith();
    await sync(wallet, [transfer(REAL)]);
    const [past] = await rowsTo(workspaceId, REAL);
    const named = await names.name(workspaceId, 'user-1', null, past.id, 'Coffee Shop');
    await rule.set(workspaceId, 'user-1', named.payeeId, true);

    await sync(wallet, [transfer(REAL), transfer(LOOK_ALIKE)]);
    const fresh = await newRowsAfter(workspaceId, new Set([past.id]));
    await listen(workspaceId, fresh.map(row => row.id));

    const after = await txRepo.find({ where: fresh.map(row => ({ id: row.id })) });
    expect(
      after.map(row => [row.counterpartyAccount, row.payeeId, row.countsAsFlow]).sort(),
    ).toEqual(
      [
        [REAL, named.payeeId, true],
        [LOOK_ALIKE, null, false],
      ].sort(),
    );
  });

  it('lets a swap leg paired after the sync lose the tick, and not get it back', async () => {
    const { workspaceId, wallet } = await walletWith();
    await sync(wallet, [transfer(REAL)]);
    const [past] = await rowsTo(workspaceId, REAL);
    const named = await names.name(workspaceId, 'user-1', null, past.id, 'Coffee Shop');
    await rule.set(workspaceId, 'user-1', named.payeeId, true);

    await sync(wallet, [transfer(REAL)]);
    const [leg] = await newRowsAfter(workspaceId, new Set([past.id]));
    await listen(workspaceId, [leg.id]);
    expect((await txRepo.findOneByOrFail({ id: leg.id })).countsAsFlow).toBe(true);

    await txRepo.update(leg.id, { transferPairId: leg.id });
    expect((await txRepo.findOneByOrFail({ id: leg.id })).countsAsFlow).toBe(false);
    await listen(workspaceId, [leg.id]);
    await rule.set(workspaceId, 'user-1', named.payeeId, true);
    expect((await txRepo.findOneByOrFail({ id: leg.id })).countsAsFlow).toBe(false);
    expect(await rule.get(workspaceId, named.payeeId)).toMatchObject({ willChange: 1 });
  });

  it('refuses a payee that is no crypto address, and one of another workspace', async () => {
    const { workspaceId, wallet } = await walletWith();
    const shop = await dataSource.getRepository(Payee).save({ workspaceId, name: 'ACME Store' });
    await expect(rule.set(workspaceId, 'user-1', shop.id, true)).rejects.toThrow();
    expect(await rule.get(workspaceId, shop.id)).toEqual({
      countsAsFlow: false,
      isAddress: false,
      willChange: 0,
    });
    expect((await dataSource.getRepository(Payee).findOneByOrFail({ id: shop.id })).countsAsFlow).toBe(false);

    await sync(wallet, [transfer(REAL)]);
    const [row] = await rowsTo(workspaceId, REAL);
    const named = await names.name(workspaceId, 'user-1', null, row.id, 'Coffee Shop');
    const stranger = await walletWith();
    await expect(rule.set(stranger.workspaceId, 'user-2', named.payeeId, true)).rejects.toThrow();
    await expect(rule.get(stranger.workspaceId, named.payeeId)).rejects.toThrow();
    expect((await txRepo.findOneByOrFail({ id: row.id })).countsAsFlow).toBe(false);
  });

  it('follows the payee a row moves to: naming, "somebody else" and a merge', async () => {
    const { workspaceId, wallet } = await walletWith();
    await sync(wallet, [transfer(REAL), transfer(OTHER)]);
    const [real] = await rowsTo(workspaceId, REAL);
    const [other] = await rowsTo(workspaceId, OTHER);
    const shop = await names.name(workspaceId, 'user-1', null, real.id, 'Coffee Shop');
    await rule.set(workspaceId, 'user-1', shop.payeeId, true);

    // A second address named into the payee takes its rule once asked to.
    await names.name(workspaceId, 'user-1', null, other.id, 'coffee shop', true);
    expect((await txRepo.findOneByOrFail({ id: other.id })).countsAsFlow).toBe(true);

    // "This address is somebody else": it leaves the payee and its rule.
    const edits = new PayeeEditsService(dataSource.getRepository(Payee), dataSource, audit, tax);
    await edits.splitAlias(workspaceId, 'user-1', shop.payeeId, keyOf(OTHER));
    expect((await txRepo.findOneByOrFail({ id: other.id })).countsAsFlow).toBe(false);

    // Merged into a payee without the rule, the shop's rows follow the target.
    const target = await names.name(workspaceId, 'user-1', null, other.id, 'Cold Storage');
    const payees = new PayeesService(
      dataSource.getRepository(Payee),
      {} as never,
      txRepo,
      dataSource,
      {} as never,
      audit,
      tax,
      {} as never,
    );
    await payees.merge(workspaceId, 'user-1', target.payeeId, { sourceIds: [shop.payeeId] });
    expect((await txRepo.findOneByOrFail({ id: real.id })).countsAsFlow).toBe(false);
  });

  it('asks every time an address joins a payee that counts, also with no past transfer to tick', async () => {
    const { workspaceId, wallet } = await walletWith();
    await sync(wallet, [transfer(REAL), transfer(OTHER), transfer(OTHER), transfer(LOOK_ALIKE)]);
    const [real] = await rowsTo(workspaceId, REAL);
    const others = await rowsTo(workspaceId, OTHER);
    const [lookAlike] = await rowsTo(workspaceId, LOOK_ALIKE);
    const shop = await names.name(workspaceId, 'user-1', null, real.id, 'Coffee Shop');
    await rule.set(workspaceId, 'user-1', shop.payeeId, true);
    const refusal = (promise: Promise<unknown>) => promise.catch((error: unknown) => error);

    // Unconfirmed, the naming is refused with how many past transfers would count, and changes nothing.
    const refused = await refusal(names.name(workspaceId, 'user-1', null, others[0].id, 'coffee shop'));
    expect(refused).toBeInstanceOf(ConflictException);
    expect((refused as ConflictException).getResponse()).toMatchObject({
      code: 'CRYPTO_ADDRESS_STARTS_COUNTING',
      params: { count: others.length },
    });
    const untouched = await txRepo.find({ where: others.map(row => ({ id: row.id })) });
    expect(untouched.map(row => [row.payeeId, row.countsAsFlow])).toEqual(
      others.map(() => [null, false]),
    );

    // Confirmed, the address joins and its transfers count.
    const joined = await names.name(workspaceId, 'user-1', null, others[0].id, 'coffee shop', true);
    expect(joined.payeeId).toBe(shop.payeeId);
    expect(await flags(others.map(row => row.id))).toEqual(
      Object.fromEntries(others.map(row => [row.id, true])),
    );

    // A look-alike with nothing to tick now (no price) is asked about all the same: later transfers would count.
    await txRepo.update({ id: lookAlike.id }, { amount: null as never });
    const asked = await refusal(names.name(workspaceId, 'user-1', null, lookAlike.id, 'Coffee Shop'));
    expect((asked as ConflictException).getResponse()).toMatchObject({ params: { count: 0 } });
    expect((await txRepo.findOneByOrFail({ id: lookAlike.id })).payeeId).toBeNull();

    // Renaming the payee's own address, or naming into a payee without the rule, asks nothing.
    await expect(names.name(workspaceId, 'user-1', null, real.id, 'Coffee Shop')).resolves.toMatchObject({
      payeeId: shop.payeeId,
    });
    await expect(names.name(workspaceId, 'user-1', null, lookAlike.id, 'Unknown sender')).resolves.toBeTruthy();
  });

  it('asks before a merge brings an address into a payee that counts; unconfirmed, both payees stay', async () => {
    const { workspaceId, wallet } = await walletWith();
    await sync(wallet, [transfer(REAL), transfer(OTHER), transfer(LOOK_ALIKE)]);
    const [real] = await rowsTo(workspaceId, REAL);
    const [other] = await rowsTo(workspaceId, OTHER);
    const [lookAlike] = await rowsTo(workspaceId, LOOK_ALIKE);
    const shop = await names.name(workspaceId, 'user-1', null, real.id, 'Coffee Shop');
    const cafe = await names.name(workspaceId, 'user-1', null, other.id, 'Corner Cafe');
    const dust = await names.name(workspaceId, 'user-1', null, lookAlike.id, 'Dust');
    await rule.set(workspaceId, 'user-1', shop.payeeId, true);
    const payeeRepo = dataSource.getRepository(Payee);
    const payees = mergingPayees();
    const refusal = (promise: Promise<unknown>) => promise.catch((error: unknown) => error);
    const aliasOf = async (address: string) =>
      (
        await dataSource.query('SELECT payee_id FROM payee_aliases WHERE workspace_id = $1 AND payee_key = $2', [
          workspaceId,
          keyOf(address),
        ])
      )[0]?.payee_id;

    // Unconfirmed, the merge is refused with how many past transfers would count, and nothing moves.
    const refused = await refusal(payees.merge(workspaceId, 'user-1', shop.payeeId, { sourceIds: [cafe.payeeId] }));
    expect(refused).toBeInstanceOf(ConflictException);
    expect((refused as ConflictException).getResponse()).toMatchObject({
      code: 'CRYPTO_ADDRESS_STARTS_COUNTING',
      params: { count: 1 },
    });
    expect(await payeeRepo.countBy({ id: cafe.payeeId })).toBe(1);
    const kept = await txRepo.findOneByOrFail({ id: other.id });
    expect([kept.payeeId, kept.countsAsFlow]).toEqual([cafe.payeeId, false]);
    expect(await aliasOf(OTHER)).toBe(cafe.payeeId);

    // Confirmed, the payee folds in and its address's transfers count.
    await expect(
      payees.merge(workspaceId, 'user-1', shop.payeeId, { sourceIds: [cafe.payeeId], countTransfers: true }),
    ).resolves.toMatchObject({ merged: 1 });
    expect(await txRepo.findOneByOrFail({ id: other.id })).toMatchObject({ payeeId: shop.payeeId, countsAsFlow: true });
    expect(await aliasOf(OTHER)).toBe(shop.payeeId);
    expect((audit as unknown as { createEvent: ReturnType<typeof vi.fn> }).createEvent).toHaveBeenLastCalledWith(
      expect.objectContaining({ meta: expect.objectContaining({ countTransfers: true, transfers: 1 }) }),
    );

    // An address with nothing to tick now (no price) is asked about all the same: later transfers would count.
    await txRepo.update({ id: lookAlike.id }, { amount: null as never });
    const asked = await refusal(payees.merge(workspaceId, 'user-1', shop.payeeId, { sourceIds: [dust.payeeId] }));
    expect((asked as ConflictException).getResponse()).toMatchObject({ params: { count: 0 } });
    expect(await aliasOf(LOOK_ALIKE)).toBe(dust.payeeId);

    // A payee bringing no address, or a merge into a payee without the rule, asks nothing.
    const notes = await payeeRepo.save({ workspaceId, name: 'Paper Notes' });
    await expect(
      payees.merge(workspaceId, 'user-1', shop.payeeId, { sourceIds: [notes.id] }),
    ).resolves.toMatchObject({ merged: 1 });
    const plain = await payeeRepo.save({ workspaceId, name: 'Member One' });
    await expect(
      payees.merge(workspaceId, 'user-1', plain.id, { sourceIds: [dust.payeeId] }),
    ).resolves.toMatchObject({ merged: 1 });
    expect(await aliasOf(LOOK_ALIKE)).toBe(plain.id);
  });

  it('unticks a row made private after the rule ticked it, when the rule goes off', async () => {
    const { workspaceId, wallet } = await walletWith();
    await sync(wallet, [transfer(REAL)]);
    const [row] = await rowsTo(workspaceId, REAL);
    const named = await names.name(workspaceId, 'user-1', null, row.id, 'Coffee Shop');
    await rule.set(workspaceId, 'user-1', named.payeeId, true);
    await txRepo.update(row.id, { isPrivate: true });

    expect(await rule.get(workspaceId, named.payeeId)).toMatchObject({ willChange: 1 });
    expect(await rule.set(workspaceId, 'user-1', named.payeeId, false)).toEqual({ updated: 1 });
    expect((await txRepo.findOneByOrFail({ id: row.id })).countsAsFlow).toBe(false);
  });

  it('never ticks a look-alike named as a payee of its own', async () => {
    const { workspaceId, wallet } = await walletWith();
    await sync(wallet, [transfer(REAL), transfer(LOOK_ALIKE)]);
    const [real] = await rowsTo(workspaceId, REAL);
    const [lookAlike] = await rowsTo(workspaceId, LOOK_ALIKE);
    const shop = await names.name(workspaceId, 'user-1', null, real.id, 'Coffee Shop');
    await names.name(workspaceId, 'user-1', null, lookAlike.id, 'Unknown sender');
    await rule.set(workspaceId, 'user-1', shop.payeeId, true);

    await sync(wallet, [transfer(LOOK_ALIKE)]);
    const fresh = await newRowsAfter(workspaceId, new Set([real.id, lookAlike.id]));
    await listen(workspaceId, fresh.map(row => row.id));

    expect(await flags([real.id, lookAlike.id, ...fresh.map(row => row.id)])).toEqual({
      [real.id]: true,
      [lookAlike.id]: false,
      ...Object.fromEntries(fresh.map(row => [row.id, false])),
    });
  });

  it('follows a row a person moves to another payee, off the rule or onto it', async () => {
    const { workspaceId, wallet } = await walletWith();
    await sync(wallet, [transfer(REAL), transfer(OTHER)]);
    const [real] = await rowsTo(workspaceId, REAL);
    const [other] = await rowsTo(workspaceId, OTHER);
    const shop = await names.name(workspaceId, 'user-1', null, real.id, 'Coffee Shop');
    await rule.set(workspaceId, 'user-1', shop.payeeId, true);
    const payees = new PayeesService(
      dataSource.getRepository(Payee),
      {} as never,
      txRepo,
      dataSource,
      { categoryForPayee: async () => null } as never,
      audit,
      tax,
      {} as never,
    );

    await payees.setTransactionPayee(workspaceId, 'user-1', real.id, { name: 'Member One' });
    expect((await txRepo.findOneByOrFail({ id: real.id })).countsAsFlow).toBe(false);

    // Onto a payee that counts, the row's address moves too: asked first, as naming it is.
    const refused = await payees
      .setTransactionPayee(workspaceId, 'user-1', other.id, { payeeId: shop.payeeId })
      .catch((error: unknown) => error);
    expect((refused as ConflictException).getResponse()).toMatchObject({
      code: 'CRYPTO_ADDRESS_STARTS_COUNTING',
      params: { count: 1 },
    });
    const unmoved = await txRepo.findOneByOrFail({ id: other.id });
    expect([unmoved.payeeId, unmoved.countsAsFlow]).toEqual([null, false]);
    const aliases = await dataSource.query(
      'SELECT 1 FROM payee_aliases WHERE workspace_id = $1 AND payee_key = $2',
      [workspaceId, keyOf(OTHER)],
    );
    expect(aliases).toEqual([]);

    await payees.setTransactionPayee(workspaceId, 'user-1', other.id, {
      payeeId: shop.payeeId,
      countTransfers: true,
    });
    expect((await txRepo.findOneByOrFail({ id: other.id })).countsAsFlow).toBe(true);
  });

  it('lets a sync that files rows while the rule is being turned off wait for it, and not tick', async () => {
    const { workspaceId, wallet } = await walletWith();
    await sync(wallet, [transfer(REAL)]);
    const [past] = await rowsTo(workspaceId, REAL);
    const named = await names.name(workspaceId, 'user-1', null, past.id, 'Coffee Shop');
    await rule.set(workspaceId, 'user-1', named.payeeId, true);
    await sync(wallet, [transfer(REAL)]);
    const [fresh] = await newRowsAfter(workspaceId, new Set([past.id]));

    // What `set(false)` does, held open; the listener runs on another connection meanwhile.
    const switching = dataSource.createQueryRunner();
    await switching.connect();
    await switching.startTransaction();
    try {
      await switching.manager.query('SELECT id FROM payees WHERE id = $1 FOR UPDATE', [named.payeeId]);
      await switching.manager.query('UPDATE payees SET counts_as_flow = false WHERE id = $1', [
        named.payeeId,
      ]);
      await setPayeeRows(switching.manager, workspaceId, named.payeeId, false);
      const following = followPayeeFlags(dataSource.manager, workspaceId, [fresh.id]);
      await new Promise(resolve => setTimeout(resolve, 300));
      await switching.commitTransaction();
      await following;
    } finally {
      await switching.release();
    }

    expect(await flags([past.id, fresh.id])).toEqual({ [past.id]: false, [fresh.id]: false });
  });

  it('lets a naming that joins while the rule is being turned on wait for it, and ask', async () => {
    const { workspaceId, wallet } = await walletWith();
    await sync(wallet, [transfer(REAL), transfer(OTHER)]);
    const [real] = await rowsTo(workspaceId, REAL);
    const [other] = await rowsTo(workspaceId, OTHER);
    const shop = await names.name(workspaceId, 'user-1', null, real.id, 'Coffee Shop');

    // What `set(true)` does, held open; the naming runs on another connection meanwhile.
    const switching = dataSource.createQueryRunner();
    await switching.connect();
    await switching.startTransaction();
    let naming: Promise<unknown> = Promise.resolve();
    try {
      await switching.manager.query('SELECT id FROM payees WHERE id = $1 FOR UPDATE', [shop.payeeId]);
      await switching.manager.query('UPDATE payees SET counts_as_flow = true WHERE id = $1', [
        shop.payeeId,
      ]);
      naming = names
        .name(workspaceId, 'user-1', null, other.id, 'coffee shop')
        .catch((error: unknown) => error);
      await new Promise(resolve => setTimeout(resolve, 300));
      await switching.commitTransaction();
    } finally {
      await switching.release();
    }

    expect(((await naming) as ConflictException).getResponse()).toMatchObject({
      code: 'CRYPTO_ADDRESS_STARTS_COUNTING',
    });
    expect((await txRepo.findOneByOrFail({ id: other.id })).payeeId).toBeNull();
  });

  it('lets a merge wait for an address named into a payee it folds in, and ask', async () => {
    const { workspaceId, wallet } = await walletWith();
    await sync(wallet, [transfer(REAL)]);
    const [real] = await rowsTo(workspaceId, REAL);
    const shop = await names.name(workspaceId, 'user-1', null, real.id, 'Coffee Shop');
    await rule.set(workspaceId, 'user-1', shop.payeeId, true);
    const notes = await dataSource.getRepository(Payee).save({ workspaceId, name: 'Paper Notes' });

    // An address named into Paper Notes, held open; the merge runs on another connection meanwhile.
    const naming = dataSource.createQueryRunner();
    await naming.connect();
    await naming.startTransaction();
    let merging: Promise<unknown> = Promise.resolve();
    try {
      await naming.manager.query(
        'INSERT INTO payee_aliases (workspace_id, payee_key, payee_id) VALUES ($1, $2, $3)',
        [workspaceId, keyOf(OTHER), notes.id],
      );
      merging = mergingPayees()
        .merge(workspaceId, 'user-1', shop.payeeId, { sourceIds: [notes.id] })
        .catch((error: unknown) => error);
      await new Promise(resolve => setTimeout(resolve, 300));
      await naming.commitTransaction();
    } finally {
      await naming.release();
    }

    expect(((await merging) as ConflictException).getResponse()).toMatchObject({
      code: 'CRYPTO_ADDRESS_STARTS_COUNTING',
    });
    expect(await dataSource.getRepository(Payee).countBy({ id: notes.id })).toBe(1);
  });

  it('never folds a cut-off name into a payee that counts its transfers on its own: nobody is there to ask', async () => {
    const { workspaceId, wallet } = await walletWith();
    await sync(wallet, [transfer(REAL), transfer(OTHER)]);
    const [real] = await rowsTo(workspaceId, REAL);
    const [other] = await rowsTo(workspaceId, OTHER);
    const shop = await names.name(workspaceId, 'user-1', null, real.id, 'ACME Trading House');
    const cut = await names.name(workspaceId, 'user-1', null, other.id, 'ACME Trad');
    // The same names in a bank statement, cut off by the bank in the second.
    await dataSource.query(
      `INSERT INTO payee_aliases (workspace_id, payee_key, payee_id) VALUES ($1, 'acme trading house', $2), ($1, 'acme trad', $3)`,
      [workspaceId, shop.payeeId, cut.payeeId],
    );
    await rule.set(workspaceId, 'user-1', shop.payeeId, true);

    const merges = await dataSource.transaction(manager =>
      mergeTruncatedPayees(manager, workspaceId, [cut.payeeId]),
    );

    expect(merges).toEqual([]);
    expect(await txRepo.findOneByOrFail({ id: other.id })).toMatchObject({
      payeeId: cut.payeeId,
      countsAsFlow: false,
    });
  });
});
