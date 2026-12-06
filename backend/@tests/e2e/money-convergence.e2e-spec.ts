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
  NEGATIVE_MONTH,
  NEGATIVE_MONTH_END,
  seedMoneyFixture,
  stubRateProviders,
  UNRATED,
  UNRATED_MONTH,
  UNRATED_MONTH_END,
} from './helpers/money-fixture';

/**
 * The safety net for the single money core: the same workspace read through
 * every money screen, what they agree on and where they do not yet.
 *
 * "Agree" tests pin what the screens already say alike: a step may move such a
 * figure only on all of them at once. "Differ" tests pin today's two figures and
 * name the step of the plan that changes them: that step edits the expectation,
 * so no figure moves unseen.
 *
 * `MONEY_SNAPSHOT=<file>` writes every answer, ids and instants masked, to
 * compare two commits run on the same day: a step that claims to change no
 * figure must give the same file. A step that touches a module this file does
 * not reach first adds that module's screens here.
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
  const monthly = (month: string) =>
    `/reports/monthly?year=${month.slice(0, 4)}&month=${Number(month.slice(5))}`;
  const mapOf = (month: string, end: string) =>
    `/reports/cash-flow-map?dateFrom=${month}-01&dateTo=${end}`;
  const urls = {
    cashFlowMap: () => `/reports/cash-flow-map?${range}`,
    spendFlow: () => `/reports/spend-flow?${range}`,
    topCategories: () => `/reports/top-categories?${range}`,
    monthly: () => monthly(LAST_MONTH),
    negativeMap: () => mapOf(NEGATIVE_MONTH, NEGATIVE_MONTH_END),
    negativeMonthly: () => monthly(NEGATIVE_MONTH),
    negativeDashboard: () => `/dashboard?range=month&date=${NEGATIVE_MONTH_END}`,
    unratedMap: () => mapOf(UNRATED_MONTH, UNRATED_MONTH_END),
    unratedMonthly: () => monthly(UNRATED_MONTH),
    unratedDashboard: () => `/dashboard?range=month&date=${UNRATED_MONTH_END}`,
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
    // B4 moves the agreeing figures below, all together: see the Food pair.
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
      // The other two send float sums, whose last digit follows the order of the rows.
      for (const [income, expense] of [
        [monthly.summary.totalIncome, monthly.summary.totalExpense],
        [topCategories.totals.income, topCategories.totals.expense],
      ]) {
        expect(income).toBeCloseTo(2001.01, 10);
        expect(expense).toBeCloseTo(18.55, 10);
      }
    });

    // 2712.90 and 200 EUR, and 93.523 KWD at today's 4: 3286.992.
    it('on what the accounts hold: wallets, balance sheet and net worth', () => {
      const { wallets, walletSummary, balanceSheet, netWorth } = screens;
      expect(wallets.map((wallet: any) => wallet.balance).sort()).toEqual([200, 2712.9, 93.523]);
      expect(walletSummary.assets).toBe(3286.99);
      expect(balanceSheet.assets.total).toBe(3286.99);
      expect(netWorth.current).toBe(3286.99);
    });

    // The negative half: 1.125 KWD at 1 is the month's only flow.
    it('on a month that ends below zero, between the two reports', () => {
      expect(screens.negativeMap.net).toBe(-1.13);
      expect(screens.negativeMonthly.summary.difference).toBeCloseTo(-1.13, 10);
    });

    // B2 turns these totals into "no total" and edits this test.
    it('on leaving out a currency that has no rate, and naming it', () => {
      expect(screens.unratedMap.expense.total).toBe(0);
      expect(screens.unratedMap.missingRates).toEqual([UNRATED]);
      expect(screens.unratedMonthly.summary.totalExpense).toBeCloseTo(0, 10);
      expect(screens.unratedMonthly.missingRates).toEqual([UNRATED]);
      expect(screens.unratedDashboard.snapshot.expense30d).toBe(0);
      expect(screens.unratedDashboard.snapshot.notCountedRates).toEqual([UNRATED]);
    });
  });

  /**
   * Each pair says what the approved rule (each row rounded half away from
   * zero in the target currency, then summed) makes of it.
   */
  describe('differ today', () => {
    // B4, B7 → 18.57 everywhere: one exact total, 18.545, shown three ways.
    it('on the month’s spending', () => {
      expect(screens.cashFlowMap.expense.total).toBe(18.55);
      expect(screens.spendFlow.total).toBe(18.54);
      expect(screens.dashboardMonth.snapshot.expense30d).toBeCloseTo(18.545, 10);
    });

    // B4, B7 → 2001.01: the dashboard sends the unrounded sum.
    it('on the month’s income', () => {
      expect(screens.cashFlowMap.income.total).toBe(2001.01);
      expect(screens.dashboardMonth.snapshot.income30d).toBeCloseTo(2001.005, 10);
    });

    // B7 → −1.13.
    it('on the net below zero', () => {
      expect(screens.negativeDashboard.snapshot.netFlow30d).toBeCloseTo(-1.125, 10);
      expect(screens.negativeMap.net).toBe(-1.13);
    });

    // B7 → 5.45: summed from rounded rows by one, from exact rows by the other.
    it('on one day’s spending', () => {
      const day = (rows: any[]) => rows.find(row => row.date === `${LAST_MONTH}-04`).expense;
      // A float sum: its last digit follows the order the rows came in.
      expect(day(screens.monthly.dailyTrends)).toBeCloseTo(5.44, 10);
      expect(day(screens.dashboardMonth.cashFlow)).toBeCloseTo(5.43, 10);
    });

    // B4, B7 → 17.44 on every screen that today agrees on 17.42; top categories
    // also stops adding the refund to the spending and calling it income.
    it('on a category with a refund', () => {
      const food = named<any>(screens.topCategories.categories, 'Food');
      expect(food.amount).toBeCloseTo(18.43, 10);
      expect(food.type).toBe('income');
      expect(lastMonthOf(screens.food)).toBe(17.42);
    });

    // B5: the dashboard now counts what the accounts hold, 1000 EUR + 100.123 KWD at 4 and the
    // month's rows, plus the rows booked to no account that rate: 0.40 of yen spent. Net worth
    // and the wallets still stop at the accounts, 3286.99; the gap is exactly that yen row, and
    // its move into the net worth page's total is the next B5 commit. The 500 of the currency
    // without a rate is left out and named on both, not counted at face value any more.
    it('on the balance: the rows booked to no account', () => {
      const unassignedYen = 0.4;
      expect(screens.dashboard.snapshot.totalBalance).toBe(3286.59);
      expect(screens.netWorth.current).toBe(3286.99);
      expect(screens.netWorth.current - screens.dashboard.snapshot.totalBalance).toBeCloseTo(
        unassignedYen,
        10,
      );
      expect(screens.dashboard.snapshot.missingRates).toEqual([UNRATED]);
    });
  });
});
