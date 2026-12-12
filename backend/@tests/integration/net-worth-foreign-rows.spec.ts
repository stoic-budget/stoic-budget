/**
 * Integration test — a row in another currency on an account counts in net
 * worth the way the Accounts page shows it, against a real Postgres.
 *
 * The Accounts page converts such a row into the account's currency at the
 * rate of the row's own day, once. Net worth then converts the account's
 * balance at each chart day's rate, as it does for every account. It used to
 * keep the row in its own currency and value it at the chart day instead, so
 * net worth drifted away from the Accounts page whenever the rate moved.
 */
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Client } from 'pg';
import { DataSource } from 'typeorm';

import * as entityIndex from '../../src/entities';
import {
  Transaction,
  TransactionType,
  User,
  Wallet,
  Workspace,
  WorkspaceMember,
  WorkspaceRole,
} from '../../src/entities';
import { AuditService } from '../../src/modules/audit/audit.service';
import { BalanceService } from '../../src/modules/balance/balance.service';
import { BalancePropertyService } from '../../src/modules/balance/property/balance-property.service';
import { ExchangeRatesService } from '../../src/modules/exchange-rates/exchange-rates.service';
import { NetWorthService } from '../../src/modules/net-worth/net-worth.service';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_net_worth_foreign_rows_${process.pid}`;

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

const isoDate = (date: Date) => date.toISOString().slice(0, 10);
const TODAY = isoDate(new Date());
const SPENT_ON = isoDate(new Date(Date.now() - 10 * 86_400_000));
const OPENED_EUR = 1000;
const SPENT_USD = 110;
/** Dollars per euro on the day of the row, and today. */
const USD_PER_EUR_THEN = 1.1;
const USD_PER_EUR_TODAY = 1.2;
/** The Accounts page: 1,000 EUR less 110 USD at that day's rate. */
const BALANCE_EUR = OPENED_EUR - SPENT_USD / USD_PER_EUR_THEN;

describe('net worth values a foreign row at its own day (real Postgres)', () => {
  vi.setConfig({ testTimeout: 180_000 });

  let dataSource: DataSource;
  let workspaceId: string;
  let netWorth: NetWorthService;
  let balance: BalanceService;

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

    const usdPerEur = (date: string) => (date < TODAY ? USD_PER_EUR_THEN : USD_PER_EUR_TODAY);
    const rates = {
      getRateOrNull: vi.fn(async (from: string, to: string, date: string) => {
        if (from === 'USD' && to === 'EUR') return 1 / usdPerEur(date);
        return from === 'EUR' && to === 'USD' ? usdPerEur(date) : null;
      }),
      getRateCurve: vi.fn(async (from: string, to: string, fromDate: string) =>
        from === 'EUR' && to === 'USD'
          ? [
              { date: fromDate, rate: USD_PER_EUR_THEN },
              { date: TODAY, rate: USD_PER_EUR_TODAY },
            ]
          : [],
      ),
      getRateQuote: vi.fn(async () => null),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        NetWorthService,
        BalanceService,
        BalancePropertyService,
        { provide: ExchangeRatesService, useValue: rates },
        { provide: AuditService, useValue: { createEvent: vi.fn() } },
        { provide: CACHE_MANAGER, useValue: { get: vi.fn(), set: vi.fn(), del: vi.fn() } },
        ...ENTITIES.map(entity => ({
          provide: getRepositoryToken(entity),
          useValue: dataSource.getRepository(entity),
        })),
      ],
    }).compile();
    netWorth = moduleRef.get(NetWorthService);
    balance = moduleRef.get(BalanceService);

    workspaceId = (
      await dataSource.getRepository(Workspace).save({ name: 'Dollars WS', currency: 'USD' })
    ).id;
    const userRepo = dataSource.getRepository(User);
    const userId = (
      await userRepo.save(
        userRepo.create({
          email: 'member-1@example.com',
          passwordHash: 'x',
          name: 'Member One',
          workspaceId,
        }),
      )
    ).id;
    await dataSource
      .getRepository(WorkspaceMember)
      .save({ workspaceId, userId, role: WorkspaceRole.OWNER });
    const walletId = (
      await dataSource.getRepository(Wallet).save({
        workspaceId,
        userId,
        name: 'Euro account',
        currency: 'EUR',
        initialBalance: OPENED_EUR,
      })
    ).id;
    const txRepo = dataSource.getRepository(Transaction);
    await txRepo.save(
      txRepo.create({
        workspaceId,
        walletId,
        transactionDate: new Date(SPENT_ON),
        counterpartyName: 'ACME Store',
        paymentPurpose: 'Wireless Buds',
        currency: 'USD',
        transactionType: TransactionType.EXPENSE,
        amount: SPENT_USD,
        debit: SPENT_USD,
        credit: null,
        isVerified: true,
      }),
    );
    // No pound rate on any day: no total while this row is there, and the pound is listed.
    await txRepo.save(
      txRepo.create({
        workspaceId,
        walletId,
        transactionDate: new Date(SPENT_ON),
        counterpartyName: 'ACME Store',
        paymentPurpose: 'Wireless Buds',
        currency: 'GBP',
        transactionType: TransactionType.EXPENSE,
        amount: 40,
        debit: 40,
        credit: null,
        isVerified: true,
      }),
    );
    // Every migration runs first: more than the default hook timeout.
  }, 180_000);

  afterAll(async () => {
    await dataSource?.destroy();
    const admin = new Client({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  });

  it('gives no total while the pound has no rate, and lists it', async () => {
    const result = await netWorth.getNetWorth(workspaceId, { range: '30d' });
    const sheet = await balance.getBalanceSheet(workspaceId);

    expect(result.current).toBeNull();
    expect(result.assetsTotal).toBeNull();
    expect(result.missingRates).toEqual(['GBP']);
    expect(sheet.assets.total).toBeNull();
    expect(sheet.missingRates).toEqual(['GBP']);
  });

  // The pound row goes first: the two figures below need an account every row of which has a rate.
  describe('once the pound row is gone', () => {
    beforeAll(async () => {
      await dataSource.getRepository(Transaction).delete({ workspaceId, currency: 'GBP' });
    });

    it("is the account's balance at today's rate, not the row at today's rate", async () => {
      const result = await netWorth.getNetWorth(workspaceId, { range: '30d' });

      expect(result.currency).toBe('USD');
      expect(result.current).toBeCloseTo(BALANCE_EUR * USD_PER_EUR_TODAY, 2);
      expect(result.missingRates).toEqual([]);
    });

    it('the balance sheet reads the same cash', async () => {
      const sheet = await balance.getBalanceSheet(workspaceId);

      expect(sheet.currency).toBe('USD');
      expect(sheet.assets.total).toBeCloseTo(BALANCE_EUR * USD_PER_EUR_TODAY, 2);
      expect(sheet.missingRates).toEqual([]);
    });
  });
});
