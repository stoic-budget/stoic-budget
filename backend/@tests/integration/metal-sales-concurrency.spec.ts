/**
 * Integration test — two sales of one metal lot at the same moment, against a
 * real Postgres (#1131).
 *
 * Only a database shows whether two overlapping requests serialise on the lot:
 * a mocked repository runs them one after another. Scratch database, real
 * migrations, the real MetalsService; prices, balance seeding and snapshots are
 * stubbed.
 */
import { getRepositoryToken } from '@nestjs/typeorm';
import { Test } from '@nestjs/testing';
import { Client } from 'pg';
import { DataSource } from 'typeorm';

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
          useValue: { getRateQuote: vi.fn(async () => null), getRateOrNull: vi.fn(async () => 1) },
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

    const results = await Promise.allSettled([
      metals.sellLot(USER, workspaceId, lot.id, { proceeds: PROCEEDS }),
      metals.sellLot(USER, workspaceId, lot.id, { proceeds: PROCEEDS }),
    ]);

    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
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
});
