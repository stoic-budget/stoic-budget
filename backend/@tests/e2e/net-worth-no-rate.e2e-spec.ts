vi.mock('franc', () => ({
  franc: () => 'und',
}));

import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { BalanceSnapshot } from '../../src/entities/balance-snapshot.entity';
import { Transaction, TransactionType } from '../../src/entities/transaction.entity';
import { Wallet } from '../../src/entities/wallet.entity';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * No rate, no total, point by point: a day (or month) that holds an amount in a currency without a
 * rate is unknown, and the days before it keep their figures. XTS is the code with no rate.
 */
describe('Net worth without a rate (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `net-worth-no-rate-${Date.now()}@example.com`;
  let owner: E2eAccount;
  let fixedId: string;
  let otherId: string;
  let walletId: string;

  const server = () => app.getHttpServer();
  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const daysAgo = (days: number) =>
    new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const netWorth = async (query = 'range=30d') =>
    (await as(request(server()).get(`/reports/net-worth?${query}`)).expect(200)).body;
  const pointOn = (series: Array<{ date: string }>, date: string) =>
    series.find(point => point.date === date) as never as Record<string, number | null>;

  type Node = { id: string; code: string; isEditable: boolean; children: Node[] };
  const flatten = (nodes: Node[]): Node[] => nodes.flatMap(n => [n, ...flatten(n.children)]);

  async function row(date: string, credit: number, currency: string, wallet: string | null) {
    const repository = dataSource.getRepository(Transaction);
    return repository.save(
      repository.create({
        workspaceId: owner.workspaceId,
        userId: owner.userId,
        walletId: wallet,
        transactionDate: new Date(date),
        paymentPurpose: 'Invented income',
        counterpartyName: 'ACME Store',
        currency,
        credit,
        debit: null,
        amount: credit,
        transactionType: TransactionType.INCOME,
        isVerified: true,
      }),
    );
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);

    owner = await registerAccount(app, email, 'Member One');
    await as(request(server()).patch(`/workspaces/${owner.workspaceId}`))
      .send({ currency: 'KZT' })
      .expect(200);
    const tree = (await as(request(server()).get('/reports/balance/accounts')).expect(200)).body;
    const editable = flatten(tree.assets).filter(n => n.isEditable && n.children.length === 0);
    fixedId = editable.find(n => n.code === 'ASSET_FIXED')?.id ?? editable[0].id;
    otherId = editable.find(n => n.id !== fixedId)?.id as string;
    await as(request(server()).put('/reports/balance/snapshot'))
      .send({ accountId: fixedId, amount: 1000, currency: 'KZT', date: daysAgo(60) })
      .expect(200);
    walletId = (
      await dataSource.getRepository(Wallet).save(
        dataSource.getRepository(Wallet).create({
          userId: owner.userId,
          workspaceId: owner.workspaceId,
          name: 'Everyday',
          currency: 'KZT',
          initialBalance: 100,
          isActive: true,
        }),
      )
    ).id;
  });

  afterAll(async () => {
    if (dataSource) await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  it('makes a day unknown from an unrated movement on, and keeps the days before it', async () => {
    const unrated = await row(daysAgo(20), 50, 'XTS', walletId);

    const body = await netWorth();

    expect(pointOn(body.series, daysAgo(21))).toMatchObject({ value: 1100, assets: 1100 });
    expect(pointOn(body.series, daysAgo(20))).toMatchObject({ value: null, assets: null });
    expect(pointOn(body.series, daysAgo(0)).value).toBeNull();
    expect(body).toMatchObject({ current: null, previous: 1100, change: null, allTimeHigh: null });
    await dataSource.getRepository(Transaction).delete(unrated.id);
  });

  it('draws gaps, not smaller numbers, for a typed line without a rate', async () => {
    await dataSource.getRepository(BalanceSnapshot).save(
      dataSource.getRepository(BalanceSnapshot).create({
        workspaceId: owner.workspaceId,
        accountId: otherId,
        snapshotDate: daysAgo(10),
        amount: 500,
        currency: 'XTS',
      }),
    );

    const body = await netWorth();

    expect(body.missingRates).toEqual(['XTS']);
    expect(pointOn(body.series, daysAgo(11)).value).toBe(1100);
    expect(pointOn(body.series, daysAgo(10))).toMatchObject({ value: null, assets: null });
    expect(body).toMatchObject({ current: null, assetsTotal: null, riskyPercent: null });
    expect(body.attribution.byKind).toEqual([
      { kind: 'money', amount: null },
      { kind: 'revaluation', amount: null },
      { kind: 'fx', amount: null },
    ]);
    expect(body.attribution.byAccount).toEqual([
      expect.objectContaining({ id: otherId, amount: null }),
    ]);
    expect(body.assetLines.find((l: { id: string }) => l.id === otherId).amount).toBeNull();
    expect(body.assetLines.find((l: { id: string }) => l.id === fixedId).amount).toBe(1000);
    expect([body.breakdown, body.byRisk, body.byRole]).toEqual([[], [], []]);
    const group = body.groups.find((g: { lines: Array<{ id: string }> }) =>
      g.lines.some(l => l.id === otherId),
    );
    expect(group.amount).toBeNull();
    expect(group.series.at(-1)).toBeNull();
    expect(group.series[0]).not.toBeNull();
    expect(body.savings).toMatchObject({ kept: null });

    // A window that ends before the amount is wholly known.
    const before = await netWorth(`range=30d&to=${daysAgo(15)}`);
    expect(before).toMatchObject({ current: 1100, change: 0 });
    expect(before.attribution.byKind).toEqual([]);

    const ounces = await netWorth('range=30d&denominate=XAU');
    if (ounces.denominated) expect(ounces.denominated.current).toBeNull();
  });

  it('answers the balance sheet with the typed value in its own currency', async () => {
    const sheet = (await as(request(server()).get('/reports/balance/sheet')).expect(200)).body;
    const nodes = flatten(sheet.assets.sections) as Array<
      Node & { amount: number | null; entered?: { amount: number; currency: string } | null }
    >;

    expect(nodes.find(n => n.id === otherId)).toMatchObject({
      amount: null,
      entered: { amount: 500, currency: 'XTS' },
    });
    expect(nodes.find(n => n.id === fixedId)).toMatchObject({ amount: 1000, entered: null });
    expect(sheet.assets.total).toBeNull();
  });

  it('answers the monthly cash flow with unknown months, not smaller ones', async () => {
    const thisMonth = daysAgo(0).slice(0, 7);
    const past = new Date(`${thisMonth}-15T00:00:00Z`);
    past.setUTCMonth(past.getUTCMonth() - 2);
    const pastMonth = past.toISOString().slice(0, 7);
    await row(`${pastMonth}-10`, 70, 'KZT', null);
    await row(`${thisMonth}-01`, 30, 'KZT', null);
    await row(`${thisMonth}-01`, 40, 'XTS', null);

    const body = (await as(request(server()).get('/dashboard/cash-flow?range=12m')).expect(200)).body;
    const month = (key: string) => body.points.find((p: { month: string }) => p.month === key);

    expect(month(pastMonth)).toMatchObject({ income: 70, expense: 0, net: 70 });
    expect(month(thisMonth)).toMatchObject({ income: null, expense: 0, net: null });
    expect(body.totals).toEqual({ income: null, expense: 0, net: null });
    expect(body.notCountedRates).toEqual(['XTS']);
  });
});
