vi.mock('franc', () => ({
  franc: () => 'und',
}));

import { writeFileSync } from 'node:fs';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { deleteUserByEmail, e2eTestingModule } from './helpers/e2e-app';
import {
  LAST_MONTH,
  LAST_MONTH_END,
  type MoneyFixture,
  maskedSnapshot,
  seedMoneyFixture,
  stubRateProviders,
  UNRATED,
} from './helpers/money-fixture';

/**
 * The safety net for the single money core: the same workspace read through
 * every money screen, what they agree on and where they do not yet.
 *
 * "Agree" tests must stay green through every step. "Differ" tests pin today's
 * two figures and name the step of the plan that changes them: that step edits
 * the expectation, so no figure moves unseen.
 *
 * `MONEY_SNAPSHOT=<file>` writes every answer, ids and instants masked, to
 * compare two commits run on the same day: a step that claims to change no
 * figure must give the same file.
 *
 * Not reached here, so a change to their rounding is not caught by this file:
 * invoices, payables, subscriptions, budgets, goals, tax, DATEV, ledger,
 * crypto, investments, metals, loans, forecast, insights, exports, receipts,
 * statement parsing and every frontend calculation.
 */
describe('Money screens converge (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let fixture: MoneyFixture;
  const email = `money-net-${Date.now()}@example.com`;
  const range = `dateFrom=${LAST_MONTH}-01&dateTo=${LAST_MONTH_END}`;
  const urls = {
    cashFlowMap: () => `/reports/cash-flow-map?${range}`,
    spendFlow: () => `/reports/spend-flow?${range}`,
    topCategories: () => `/reports/top-categories?${range}`,
    monthly: () =>
      `/reports/monthly?year=${LAST_MONTH.slice(0, 4)}&month=${Number(LAST_MONTH.slice(5))}`,
    dashboardMonth: () => `/dashboard?range=month&date=${LAST_MONTH_END}`,
    dashboard: () => '/dashboard',
    food: () => `/categories/${fixture.categories.food}/summary`,
    travel: () => `/categories/${fixture.categories.travel}/summary`,
    wallets: () => '/wallets',
    walletSummary: () => '/wallets/summary',
    balanceSheet: () => '/reports/balance/sheet',
    netWorth: () => '/reports/net-worth?range=90d',
    payees: () => '/payees',
  };
  let screens: Record<keyof typeof urls, any>;

  const named = <T extends { name?: string; categoryName?: string }>(rows: T[], name: string) =>
    rows.find(row => (row.name ?? row.categoryName ?? '').startsWith(`${name} `)) as T;
  const lastMonthOf = (summary: any): number =>
    summary.months.find((entry: { month: string }) => entry.month === LAST_MONTH).amount;

  beforeAll(async () => {
    stubRateProviders();
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    fixture = await seedMoneyFixture(app, dataSource, email);

    const entries: [string, any][] = [];
    for (const [key, url] of Object.entries(urls)) {
      entries.push([key, await fixture.get(url())]);
    }
    screens = Object.fromEntries(entries) as typeof screens;
    if (process.env.MONEY_SNAPSHOT) {
      writeFileSync(process.env.MONEY_SNAPSHOT, maskedSnapshot(screens, email));
    }
  });

  afterAll(async () => {
    if (dataSource && fixture) {
      await dataSource.query('DELETE FROM transactions WHERE workspace_id = $1', [
        fixture.owner.workspaceId,
      ]);
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  describe('agree', () => {
    // Food: 1.005 + 2.675 + 1.005×3 KWD + 100 JPY×0.00625 + 10.10 EUR = 17.42.
    it('on what a category spent last month', () => {
      const { food, cashFlowMap, spendFlow, monthly } = screens;
      expect(lastMonthOf(food)).toBe(17.42);
      expect(named<any>(cashFlowMap.expense.categories, 'Food').amount).toBe(17.42);
      expect(named<any>(spendFlow.nodes.filter((n: any) => n.kind === 'category'), 'Food').amount)
        .toBe(17.42);
      expect(named<any>(monthly.categoryDistribution, 'Food').amount).toBeCloseTo(17.42, 10);
    });

    it('on the month’s totals between the three reports', () => {
      const { cashFlowMap, monthly, topCategories } = screens;
      expect([cashFlowMap.income.total, cashFlowMap.expense.total]).toEqual([2001.01, 18.55]);
      expect([monthly.summary.totalIncome, monthly.summary.totalExpense]).toEqual([2001.01, 18.55]);
      expect([topCategories.totals.income, topCategories.totals.expense]).toEqual([2001.01, 18.55]);
    });

    // 2712.90 EUR + 94.65 KWD at today's 4.
    it('on what the accounts hold: wallets, balance sheet and net worth', () => {
      const { wallets, walletSummary, balanceSheet, netWorth } = screens;
      const inEuro = wallets.map((wallet: any) =>
        wallet.currency === 'KWD' ? wallet.balance * 4 : wallet.balance,
      );
      expect(inEuro.reduce((sum: number, value: number) => sum + value, 0)).toBeCloseTo(3091.5, 10);
      expect(walletSummary.assets).toBe(3091.5);
      expect(balanceSheet.assets.total).toBe(3091.5);
      expect(netWorth.current).toBe(3091.5);
    });

    it('on naming a currency that has no rate', () => {
      expect(screens.cashFlowMap.missingRates).toEqual([UNRATED]);
      expect(screens.monthly.missingRates).toEqual([UNRATED]);
      expect(screens.travel.missingRates).toEqual([UNRATED]);
      expect(screens.dashboardMonth.snapshot.notCountedRates).toEqual([UNRATED]);
    });
  });

  describe('differ today', () => {
    // B4, B7: one exact total, 18.545, shown three ways.
    it('on the month’s spending', () => {
      expect(screens.cashFlowMap.expense.total).toBe(18.55);
      expect(screens.spendFlow.total).toBe(18.54);
      expect(screens.dashboardMonth.snapshot.expense30d).toBeCloseTo(18.545, 10);
    });

    // B4, B7: the dashboard sends the unrounded sum.
    it('on the month’s income', () => {
      expect(screens.cashFlowMap.income.total).toBe(2001.01);
      expect(screens.dashboardMonth.snapshot.income30d).toBeCloseTo(2001.005, 10);
    });

    // B7: the same day, summed from rounded rows by one and from exact rows by the other.
    it('on one day’s spending', () => {
      const day = (rows: any[]) => rows.find(row => row.date === `${LAST_MONTH}-04`).expense;
      // A float sum: its last digit follows the order the rows came in.
      expect(day(screens.monthly.dailyTrends)).toBeCloseTo(5.44, 10);
      expect(day(screens.dashboardMonth.cashFlow)).toBeCloseTo(5.43, 10);
    });

    // B4: top categories adds the refund to the spending and calls the category income.
    it('on a category with a refund', () => {
      const food = named<any>(screens.topCategories.categories, 'Food');
      expect([food.amount, food.type]).toEqual([18.43, 'income']);
      expect(lastMonthOf(screens.food)).toBe(17.42);
    });

    // B5, B2: the dashboard's balance has no opening balances and counts 500 of
    // the currency without a rate as 500 EUR.
    it('on the balance', () => {
      expect(screens.dashboard.snapshot.totalBalance).toBe(1390.6);
      expect(screens.netWorth.current).toBe(3091.5);
      expect(screens.dashboard.snapshot.missingRates).toEqual([UNRATED]);
    });
  });
});
