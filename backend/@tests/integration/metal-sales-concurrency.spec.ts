/**
 * Integration test — two sales of one metal lot at the same moment, against a
 * real Postgres (#1131).
 *
 * Only a database shows whether two overlapping requests serialise on the lot:
 * a mocked repository runs them one after another. Scratch database, real
 * migrations, the real MetalsService; prices, balance seeding and snapshots are
 * stubbed.
 */
import type { HttpException } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Test } from '@nestjs/testing';
import { Client } from 'pg';
import { DataSource, type EntityManager } from 'typeorm';

import * as entityIndex from '../../src/entities';
import {
  BalanceAccount,
  BalanceAccountSubType,
  BalanceAccountType,
  InvestmentAssetClass,
  InvestmentHolding,
  InvestmentMetal,
  MetalSale,
  MetalWeightUnit,
  Workspace,
} from '../../src/entities';
import { BalanceService } from '../../src/modules/balance/balance.service';
import { ExchangeRatesService } from '../../src/modules/exchange-rates/exchange-rates.service';
import { InvestmentsService } from '../../src/modules/investments/investments.service';
import { MetalsService } from '../../src/modules/investments/metals.service';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_metal_sales_${process.pid}`;
const HOOK_TIMEOUT = 180_000;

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

describe('selling a metal lot twice at once (real Postgres)', () => {
  vi.setConfig({ testTimeout: 60_000 });

  const USER = 'member-one';
  const COST = 20_000;
  const PIECES = 10;
  const PROCEEDS = 25_000;

  const getRateQuote = vi.fn(
    async (..._args: unknown[]): Promise<{ rate: number; rateDate: string } | null> => null,
  );
  let dataSource: DataSource;
  let metals: MetalsService;
  let workspaceId: string;
  let accountId: string;

  const newLot = (name: string) =>
    dataSource.getRepository(InvestmentHolding).save(
      dataSource.getRepository(InvestmentHolding).create({
        workspaceId,
        accountId,
        name,
        assetClass: InvestmentAssetClass.METAL,
        metal: InvestmentMetal.GOLD,
        quantity: PIECES,
        unitWeight: 1,
        weightUnit: MetalWeightUnit.TROY_OUNCE,
        purity: 0.9999,
        price: 2_000,
        priceCurrency: 'EUR',
        costTotal: COST,
        costCurrency: 'EUR',
      }),
    );

  /** By name: a lot sold out is deleted and its sales keep only the name. */
  const salesOf = (lotName: string) =>
    dataSource.getRepository(MetalSale).find({ where: { workspaceId, lotName } });

  /**
   * Holds the first read of a lot, locked or not, until `release`: the request
   * that made it waits there while a second one runs into it.
   */
  function holdFirstLotRead() {
    let release!: () => void;
    const released = new Promise<void>(resolve => {
      release = resolve;
    });
    let reach!: () => void;
    const reached = new Promise<void>(resolve => {
      reach = resolve;
    });
    let held = false;
    const hold = async <T>(read: Promise<T>): Promise<T> => {
      const row = await read;
      if (!held) {
        held = true;
        reach();
        await released;
      }
      return row;
    };
    const manager = dataSource.manager;
    const transaction = manager.transaction.bind(manager) as (
      work: (inner: EntityManager) => Promise<unknown>,
    ) => Promise<unknown>;
    const lots = dataSource.getRepository(InvestmentHolding);
    const findLot = lots.findOne.bind(lots);
    const spies = [
      vi.spyOn(manager, 'transaction').mockImplementation(((
        work: (inner: EntityManager) => Promise<unknown>,
      ) =>
        transaction(inner => {
          const findOne = inner.findOne.bind(inner);
          inner.findOne = ((...args: Parameters<typeof findOne>) =>
            hold(findOne(...args))) as typeof inner.findOne;
          return work(inner);
        })) as never),
      vi.spyOn(lots, 'findOne').mockImplementation((options => hold(findLot(options))) as never),
    ];
    return {
      reached,
      release: () => release(),
      restore: () => {
        release();
        for (const spy of spies) spy.mockRestore();
      },
    };
  }

  /** Returns once a query waits on a row lock, or `other` has settled without one. */
  async function untilWaitingOnLock(other: Promise<unknown>) {
    let settled = false;
    other.then(
      () => {
        settled = true;
      },
      () => {
        settled = true;
      },
    );
    for (let attempt = 0; attempt < 400 && !settled; attempt += 1) {
      const [{ waiting }] = await dataSource.query(
        `SELECT count(*)::int AS waiting FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'`,
      );
      if (waiting > 0) return;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
  }

  const codeOf = (result: PromiseSettledResult<unknown>) => {
    const error = (result as PromiseRejectedResult).reason as HttpException;
    return { status: error.getStatus(), code: (error.getResponse() as { code?: string }).code };
  };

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
        MetalsService,
        { provide: BalanceService, useValue: { seedDefaultAccounts: vi.fn() } },
        {
          provide: ExchangeRatesService,
          useValue: { getRateQuote, getRateOrNull: vi.fn(async () => 1) },
        },
        { provide: InvestmentsService, useValue: { writeSnapshot: vi.fn() } },
        ...ENTITIES.map(entity => ({
          provide: getRepositoryToken(entity),
          useValue: dataSource.getRepository(entity),
        })),
      ],
    }).compile();
    metals = moduleRef.get(MetalsService);

    workspaceId = (
      await dataSource.getRepository(Workspace).save({ name: 'Metals WS', currency: 'EUR' })
    ).id;
    accountId = (
      await dataSource.getRepository(BalanceAccount).save(
        dataSource.getRepository(BalanceAccount).create({
          workspaceId,
          code: 'ASSET_METALS_TEST',
          name: 'Precious metals',
          accountType: BalanceAccountType.ASSET,
          subType: BalanceAccountSubType.NON_CURRENT_ASSET,
        }),
      )
    ).id;
  }, HOOK_TIMEOUT);

  afterAll(async () => {
    await dataSource?.destroy();
    const admin = new Client({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  }, HOOK_TIMEOUT);

  it('records one sale when the whole lot is sold twice at once', async () => {
    const lot = await newLot('ACME Mint - Eagle Coin');
    const gate = holdFirstLotRead();
    let results: PromiseSettledResult<unknown>[];
    try {
      // The first sale holds the lot after reading it; the second runs into it.
      const first = metals.sellLot(USER, workspaceId, lot.id, { proceeds: PROCEEDS });
      await gate.reached;
      const second = metals.sellLot(USER, workspaceId, lot.id, { proceeds: PROCEEDS });
      await untilWaitingOnLock(second);
      gate.release();
      results = await Promise.allSettled([first, second]);
    } finally {
      gate.restore();
    }

    expect(results.map(result => result.status)).toEqual(['fulfilled', 'rejected']);
    expect(codeOf(results[1])).toEqual({ status: 404, code: 'METALS_LOT_NOT_FOUND' });
    const sales = await salesOf(lot.name);
    expect(sales).toHaveLength(1);
    expect(Number(sales[0].proceeds) - Number(sales[0].costBasis)).toBe(PROCEEDS - COST);
    expect(await dataSource.getRepository(InvestmentHolding).findOneBy({ id: lot.id })).toBeNull();
  });

  it('never sells more pieces than the lot holds', async () => {
    const lot = await newLot('ACME Mint - Maple Coin');
    const part = 6;

    const results = await Promise.allSettled([
      metals.sellLot(USER, workspaceId, lot.id, { quantity: part, proceeds: 1 }),
      metals.sellLot(USER, workspaceId, lot.id, { quantity: part, proceeds: 1 }),
    ]);

    expect(results.map(result => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    const refused = results.find(result => result.status === 'rejected');
    expect(String((refused as PromiseRejectedResult).reason)).toContain(
      'The lot does not hold that many pieces',
    );
    const sales = await salesOf(lot.name);
    expect(sales.map(sale => Number(sale.quantity))).toEqual([part]);
    const left = await dataSource.getRepository(InvestmentHolding).findOneByOrFail({ id: lot.id });
    expect(Number(left.quantity)).toBe(PIECES - part);
    expect(Number(left.costTotal)).toBe((COST * (PIECES - part)) / PIECES);
  });

  it('keeps a sale that commits while an edit of the lot is open', async () => {
    const lot = await newLot('ACME Mint - Panda Coin');
    const part = 6;
    const gate = holdFirstLotRead();
    try {
      // The edit holds the lot after reading it; the sale comes in meanwhile.
      const edit = metals.updateLot(USER, workspaceId, lot.id, { storageLocation: 'Box 1' });
      await gate.reached;
      const sale = metals.sellLot(USER, workspaceId, lot.id, { quantity: part, proceeds: 1 });
      await untilWaitingOnLock(sale);
      gate.release();
      await Promise.all([edit, sale]);
    } finally {
      gate.restore();
    }

    const left = await dataSource.getRepository(InvestmentHolding).findOneByOrFail({ id: lot.id });
    expect(Number(left.quantity)).toBe(PIECES - part);
    expect(Number(left.costTotal)).toBe((COST * (PIECES - part)) / PIECES);
    expect(left.storageLocation).toBe('Box 1');
  });

  it('answers 404 to an edit of a lot a sale has just sold out', async () => {
    const lot = await newLot('ACME Mint - Kangaroo Coin');
    const gate = holdFirstLotRead();
    let results: PromiseSettledResult<unknown>[];
    try {
      const sale = metals.sellLot(USER, workspaceId, lot.id, { proceeds: PROCEEDS });
      await gate.reached;
      const edit = metals.updateLot(USER, workspaceId, lot.id, { storageLocation: 'Box 2' });
      await untilWaitingOnLock(edit);
      gate.release();
      results = await Promise.allSettled([sale, edit]);
    } finally {
      gate.restore();
    }

    expect(results[0].status).toBe('fulfilled');
    expect(codeOf(results[1])).toEqual({ status: 404, code: 'METALS_LOT_NOT_FOUND' });
    // Not written back: a sold-out lot cannot be sold a second time.
    expect(await dataSource.getRepository(InvestmentHolding).findOneBy({ id: lot.id })).toBeNull();
  });

  it('does not keep a sale waiting while an edit fetches a spot quote', async () => {
    const lot = await newLot('ACME Mint - Lion Coin');
    let answer!: (quote: { rate: number; rateDate: string }) => void;
    let asked!: () => void;
    const quoteAsked = new Promise<void>(resolve => {
      asked = resolve;
    });
    getRateQuote.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          answer = resolve;
          asked();
        }),
    );

    // A different currency needs a fresh quote; the provider is slow to answer.
    const edit = metals.updateLot(USER, workspaceId, lot.id, { priceCurrency: 'USD' });
    await quoteAsked;
    const sale = metals.sellLot(USER, workspaceId, lot.id, { quantity: 6, proceeds: 1 });
    const outcome = await Promise.race([
      sale.then(() => 'sold'),
      new Promise(resolve => setTimeout(() => resolve('blocked'), 5_000)),
    ]);
    answer({ rate: 2_500, rateDate: '2026-11-27' });
    await Promise.all([edit, sale]);

    expect(outcome).toBe('sold');
    const left = await dataSource.getRepository(InvestmentHolding).findOneByOrFail({ id: lot.id });
    expect(Number(left.quantity)).toBe(4);
    expect(left).toMatchObject({ priceCurrency: 'USD' });
    expect(Number(left.price)).toBe(2_500);
  });
});
