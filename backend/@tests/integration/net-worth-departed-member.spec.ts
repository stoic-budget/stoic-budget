/**
 * Integration test — an account counts in net worth whoever created it, against
 * a real Postgres.
 *
 * The cash line used to read only the accounts created by current members,
 * while the debts read every active card and loan. Removing the member who
 * opened a joint checking account and the mortgage dropped the account from
 * net worth and kept the mortgage, though the Accounts page showed both.
 */
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Client } from 'pg';
import { DataSource } from 'typeorm';

import * as entityIndex from '../../src/entities';
import {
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
import { WalletsService } from '../../src/modules/wallets/wallets.service';
import { WorkspaceCurrencyService } from '../../src/modules/workspaces/workspace-currency.service';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_net_worth_departed_member_${process.pid}`;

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

const CHECKING = 50_000;
const MORTGAGE = 200_000;
/** Accounts Member One keeps in a second workspace: in no figure of the first. */
const OTHER_CHECKING = 7_000;
const OTHER_CARD = 3_000;

describe('net worth keeps a departed member\'s accounts (real Postgres)', () => {
  vi.setConfig({ testTimeout: 180_000 });

  let dataSource: DataSource;
  let workspaceId: string;
  let netWorth: NetWorthService;
  let balance: BalanceService;
  let wallets: WalletsService;
  let parkedId: string;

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

    const rates = {
      getRateOrNull: vi.fn(async () => null),
      getRateCurve: vi.fn(async () => []),
      getRateQuote: vi.fn(async () => null),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        NetWorthService,
        BalanceService,
        BalancePropertyService,
        WalletsService,
        { provide: WorkspaceCurrencyService, useValue: { resolve: async () => 'USD' } },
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
    wallets = moduleRef.get(WalletsService);

    workspaceId = (
      await dataSource.getRepository(Workspace).save({ name: 'Joint WS', currency: 'USD' })
    ).id;
    const userRepo = dataSource.getRepository(User);
    const memberRepo = dataSource.getRepository(WorkspaceMember);
    const [stays, leaves] = await Promise.all(
      ['Member One', 'Member Two'].map((name, index) =>
        userRepo.save(
          userRepo.create({
            email: `member-${index + 1}@example.com`,
            passwordHash: 'x',
            name,
            workspaceId,
          }),
        ),
      ),
    );
    await memberRepo.save({ workspaceId, userId: stays.id, role: WorkspaceRole.OWNER });
    const departed = await memberRepo.save({
      workspaceId,
      userId: leaves.id,
      role: WorkspaceRole.MEMBER,
    });
    const walletRepo = dataSource.getRepository(Wallet);
    const opened = (
      name: string,
      type: Wallet['type'],
      initialBalance: number,
      count = true,
      owner = { workspaceId, userId: leaves.id },
    ) =>
      walletRepo.save({
        ...owner,
        name,
        type,
        currency: 'USD',
        initialBalance,
        includeInNetWorth: count,
      });
    await opened('Joint checking', 'checking', CHECKING);
    await opened('Mortgage', 'loan', -MORTGAGE);
    parkedId = (await opened('Parked savings', 'savings', 1_000, false)).id;
    // The member who opened them leaves; the accounts stay in the workspace.
    await memberRepo.delete(departed.id);

    // Member One also belongs to another workspace, with accounts there.
    const otherWorkspaceId = (
      await dataSource.getRepository(Workspace).save({ name: 'Other WS', currency: 'USD' })
    ).id;
    await memberRepo.save({
      workspaceId: otherWorkspaceId,
      userId: stays.id,
      role: WorkspaceRole.OWNER,
    });
    const other = { workspaceId: otherWorkspaceId, userId: stays.id };
    await opened('Other checking', 'checking', OTHER_CHECKING, true, other);
    await opened('Other card', 'credit_card', -OTHER_CARD, true, other);
    await opened('Other parked', 'savings', 500, false, other);

    // Every migration runs first: more than the default hook timeout.
  }, 180_000);

  afterAll(async () => {
    await dataSource?.destroy();
    const admin = new Client({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  }, 60_000);

  // Exact figures: an account of the other workspace in any of them would show.
  it('counts the checking account and the mortgage, as the Accounts page does', async () => {
    const summary = await wallets.summary(workspaceId);
    const result = await netWorth.getNetWorth(workspaceId, { range: '30d' });

    expect(summary.assets - summary.debts).toBe(CHECKING + 1_000 - MORTGAGE);
    expect(result.current).toBeCloseTo(CHECKING - MORTGAGE, 2);
    expect(result.accountsLeftOut).toBe(1);
  });

  it('the balance sheet reads the same cash', async () => {
    const sheet = await balance.getBalanceSheet(workspaceId);

    expect(sheet.assets.total).toBeCloseTo(CHECKING + 1_000, 2);
    // Liabilities and equity together: the mortgage, and the opening balances that carry the rest.
    const debts = sheet.liabilities.sections.find(section => section.accountType === 'liability');
    expect(debts?.amount).toBeCloseTo(MORTGAGE, 2);
    expect(sheet.liabilities.total).toBeCloseTo(sheet.assets.total, 2);
    expect(sheet.difference).toBe(0);
  });

  it('lists the account set not to count among the left out', async () => {
    await expect(balance.walletsLeftOutOfNetWorth(workspaceId)).resolves.toEqual([parkedId]);
  });
});
