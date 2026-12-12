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
  BASE,
  seedMoneyFixture,
  stubRateProviders,
  UNRATED,
  UNRATED_MONTH,
  UNRATED_MONTH_END,
  ODD_MONTH,
  REFUND_MONTH,
  REFUND_MONTH_END,
  ODD_MONTH_END,
} from './helpers/money-fixture';
import { SALARY, SPENT, seedFlowsFixture } from './helpers/money-flows-fixture';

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
    refundMap: () => mapOf(REFUND_MONTH, REFUND_MONTH_END),
    refundSpendFlow: () =>
      `/reports/spend-flow?dateFrom=${REFUND_MONTH}-01&dateTo=${REFUND_MONTH_END}`,
    refundTopCategories: () =>
      `/reports/top-categories?dateFrom=${REFUND_MONTH}-01&dateTo=${REFUND_MONTH_END}`,
    refundMonthly: () => monthly(REFUND_MONTH),
    refundDashboard: () => `/dashboard?range=month&date=${REFUND_MONTH_END}`,
    oddMap: () => mapOf(ODD_MONTH, ODD_MONTH_END),
    oddSpendFlow: () => `/reports/spend-flow?dateFrom=${ODD_MONTH}-01&dateTo=${ODD_MONTH_END}`,
    oddTopCategories: () =>
      `/reports/top-categories?dateFrom=${ODD_MONTH}-01&dateTo=${ODD_MONTH_END}`,
    oddMonthly: () => monthly(ODD_MONTH),
    oddDashboard: () => `/dashboard?range=month&date=${ODD_MONTH_END}`,
    unratedMap: () => mapOf(UNRATED_MONTH, UNRATED_MONTH_END),
    unratedBudgets: () => `/budgets?date=${UNRATED_MONTH_END}`,
    unratedGoalFlow: () => `/goals/${tripGoalId}/flow?month=${UNRATED_MONTH}`,
    unratedMonthly: () => monthly(UNRATED_MONTH),
    unratedSpendFlow: () =>
      `/reports/spend-flow?dateFrom=${UNRATED_MONTH}-01&dateTo=${UNRATED_MONTH_END}`,
    unratedTopCategories: () =>
      `/reports/top-categories?dateFrom=${UNRATED_MONTH}-01&dateTo=${UNRATED_MONTH_END}`,
    unratedDashboard: () => `/dashboard?range=month&date=${UNRATED_MONTH_END}`,
    dashboardMonth: () => `/dashboard?range=month&date=${LAST_MONTH_END}`,
    dashboard: () => '/dashboard',
    food: () => `/categories/${fixture.categories.food}/summary`,
    travel: () => `/categories/${fixture.categories.travel}/summary`,
    wallets: () => '/wallets',
    commitments: () => '/dashboard/commitments?days=30',
    walletSummary: () => '/wallets/summary',
    balanceSheet: () => '/reports/balance/sheet',
    netWorth: () => '/reports/net-worth?range=90d',
    payees: () => '/payees',
    budgets: () => `/budgets?date=${LAST_MONTH_END}`,
    goalFlow: () => `/goals/${goalId}/flow?month=${LAST_MONTH}`,
    goalPlan: () => `/goals/${goalId}/plan`,
    habits: () => `/habits?month=${LAST_MONTH}`,
    tagSummary: () => `/tags/${tagId}/summary`,
    tagFlow: () =>
      `/reports/spend-flow?dateFrom=${LAST_MONTH}-01&dateTo=${LAST_MONTH_END}&type=expense&groupBy=tag`,
  };
  let tagId = '';
  let goalId = '';
  let tripGoalId = '';
  let screens: Record<keyof typeof urls, any>;

  const named = <T extends { name?: string; categoryName?: string }>(rows: T[], name: string) =>
    rows.find(row => (row.name ?? row.categoryName ?? '').startsWith(`${name} `)) as T;
  const monthOf = (summary: any, month: string): number =>
    summary.months.find((entry: { month: string }) => entry.month === month).amount;
  const lastMonthOf = (summary: any): number => monthOf(summary, LAST_MONTH);

  beforeAll(async () => {
    stubRateProviders();
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    fixture = await seedMoneyFixture(app, dataSource, email);

    goalId = (
      await fixture.post('/goals', { name: 'Eat well', targetAmount: 1000, currency: BASE })
    ).id;
    tripGoalId = (
      await fixture.post('/goals', { name: 'Trip fund', targetAmount: 1000, currency: BASE })
    ).id;
    await fixture.post('/budgets', {
      goalId,
      name: 'Food limit',
      categoryId: fixture.categories.food,
      limitAmount: 100,
      periodType: 'monthly',
      currency: BASE,
    });
    await fixture.post('/budgets', {
      goalId: tripGoalId,
      name: 'Travel limit',
      categoryId: fixture.categories.travel,
      limitAmount: 400,
      periodType: 'monthly',
      currency: BASE,
      startsOn: `${UNRATED_MONTH}-01`,
    });
    tagId = (await fixture.post('/tags', { name: 'Food trip' })).id;
    await dataSource.query(
      `INSERT INTO transaction_tags (transaction_id, tag_id)
         SELECT id, $2 FROM transactions WHERE workspace_id = $1 AND category_id = $3`,
      [fixture.owner.workspaceId, tagId, fixture.categories.food],
    );
    const habitId = (await fixture.post('/habits', { name: 'Food habit' })).id;
    await dataSource.query(
      `INSERT INTO transaction_tags (transaction_id, tag_id)
         SELECT id, $2 FROM transactions WHERE workspace_id = $1 AND category_id = $3`,
      [fixture.owner.workspaceId, habitId, fixture.categories.food],
    );
    const entries: [string, any][] = [];
    for (const [key, url] of Object.entries(urls)) {
      entries.push([key, await fixture.get(url())]);
    }
    const payeeId = (entries.find(([key]) => key === 'payees')?.[1] as any).data[0].id;
    entries.push(['payeeSummary', await fixture.get(`/payees/${payeeId}/summary`)]);
    entries.push(['payeesOverview', await fixture.get('/payees/overview')]);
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
    // Food: 1.005 + 2.675 + 1.005×3 KWD + 100 JPY×0.00625 + 10.10 EUR, less the refund of 0.335 KWD at 3
    // (row by row: 1.01 + 2.68 + 3.02 + 0.63 + 10.10 − 1.01 = 16.43): a refund lowers its category everywhere.
    // B4 moves the agreeing figures below, all together: see the Food pair.
    it('on what a category spent last month', () => {
      const { food, cashFlowMap, spendFlow, monthly } = screens;
      expect(lastMonthOf(food)).toBe(16.43);
      expect(named<any>(cashFlowMap.expense.categories, 'Food').amount).toBe(16.43);
      expect(named<any>(spendFlow.nodes.filter((n: any) => n.kind === 'category'), 'Food').amount)
        .toBe(16.43);
      expect(named<any>(monthly.categoryDistribution, 'Food').amount).toBeCloseTo(16.43, 10);
    });

    it('on what the Top tabs add up: each row converted by /exchange-rates/convert adds up to the report', async () => {
      const rows: Array<{ amount: string; currency: string; day: string; side: string }> =
        await dataSource.query(
          `SELECT COALESCE(NULLIF(debit, 0), NULLIF(credit, 0), amount)::text AS amount, currency,
                  to_char(transaction_date, 'YYYY-MM-DD') AS day,
                  CASE WHEN transaction_type::text = 'expense' THEN 'out' ELSE 'in' END AS side
             FROM transactions
            WHERE workspace_id = $1 AND category_id = $2
              AND transaction_date >= $3::date AND transaction_date <= $4::date`,
          [fixture.owner.workspaceId, fixture.categories.food, `${LAST_MONTH}-01`, LAST_MONTH_END],
        );
      const answer = await fixture.post('/exchange-rates/convert', {
        targetCurrency: BASE,
        items: rows.map(row => ({ amount: Number(row.amount), currency: row.currency, date: row.day })),
      });
      // A refund (money in on an expense category) lowers it, as the report does.
      const total = answer.results.reduce(
        (sum: number, result: any, index: number) =>
          sum + (rows[index].side === 'out' ? result.converted : -result.converted),
        0,
      );
      expect(Math.round(total * 100) / 100).toBe(lastMonthOf(screens.food));
      expect(answer.results.every((result: any) => result.missing === false)).toBe(true);
    });

    it('on a refund sent as a negative amount: the answer mirrors the charge, rounded the same way', async () => {
      const rows: Array<{ amount: string; currency: string; day: string }> = await dataSource.query(
        `SELECT COALESCE(NULLIF(debit, 0), NULLIF(credit, 0), amount)::text AS amount, currency,
                to_char(transaction_date, 'YYYY-MM-DD') AS day
           FROM transactions
          WHERE workspace_id = $1 AND category_id = $2 AND currency <> $3
            AND transaction_date >= $4::date AND transaction_date <= $5::date`,
        [fixture.owner.workspaceId, fixture.categories.food, BASE, `${LAST_MONTH}-01`, LAST_MONTH_END],
      );
      expect(rows.length).toBeGreaterThan(0);
      const items = rows.flatMap(row => [
        { amount: Number(row.amount), currency: row.currency, date: row.day },
        { amount: -Number(row.amount), currency: row.currency, date: row.day },
      ]);
      const answer = await fixture.post('/exchange-rates/convert', { targetCurrency: BASE, items });
      for (let index = 0; index < items.length; index += 2) {
        const [charge, refund] = [answer.results[index], answer.results[index + 1]];
        expect(refund.missing).toBe(false);
        expect(refund.converted).toBe(-charge.converted);
      }
    });

    it('on what makes a refund: the list names the type of a row’s category, as the report reads it', async () => {
      const list = await fixture.get(
        `/transactions?categoryId=${fixture.categories.food}&limit=100`,
      );
      const rows = (list.data ?? list.items) as Array<{ category: { type?: string } | null }>;
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every(row => row.category?.type === 'expense')).toBe(true);
    });

    it('on the month’s totals between the three reports', () => {
      const { cashFlowMap, monthly, topCategories } = screens;
      expect([cashFlowMap.income.total, cashFlowMap.expense.total]).toEqual([2000, 17.56]);
      // The other two send float sums, whose last digit follows the order of the rows.
      for (const [income, expense] of [
        [monthly.summary.totalIncome, monthly.summary.totalExpense],
        [topCategories.totals.income, topCategories.totals.expense],
      ]) {
        expect(income).toBeCloseTo(2000, 10);
        expect(expense).toBeCloseTo(17.56, 10);
      }
    });

    // 2659.90 and 200 EUR, and 93.523 KWD at today's 4: 3233.992, less the 0.40 of yen booked
    // to no account, which every figure counts too: 3233.592. The 500 of the currency without a
    // rate is also booked to no account: until a rate is set every total is a dash, never the
    // 3233.59 that left it out. The convergence of the figures themselves is the recovery test.
    it('on what the accounts hold: wallets, balance sheet and net worth', () => {
      const { wallets, walletSummary, balanceSheet, netWorth } = screens;
      expect(wallets.map((wallet: any) => wallet.balance).sort()).toEqual([200, 2659.9, 93.523]);
      expect(walletSummary.assets).toBeNull();
      expect(walletSummary.debts).toBeNull();
      expect(walletSummary.outsideAccounts).toBeNull();
      expect(balanceSheet.assets.total).toBeNull();
      expect(balanceSheet.liabilities.total).toBeNull();
      expect(balanceSheet.difference).toBeNull();
      // A sheet with no totals cannot be called out of balance.
      expect(balanceSheet.isBalanced).toBe(true);
      expect(netWorth.current).toBeNull();
      expect(netWorth.change).toBeNull();
      expect(netWorth.assetsTotal).toBeNull();
      expect(screens.dashboard.snapshot.totalBalance).toBeNull();
      // A held currency without a rate hides the balance, not the bills (they are in the base currency).
      expect(screens.dashboard.snapshot.totalPayable).not.toBeNull();
      // The currency without a rate is named on each; net worth names the two it only carries
      // back to a first quote as well (those carry a figure).
      expect(screens.dashboard.snapshot.missingRates).toEqual([UNRATED]);
      expect(balanceSheet.missingRates).toEqual([UNRATED]);
      expect(netWorth.missingRates).toContain(UNRATED);
      expect(walletSummary.unconverted.map((row: any) => row.currency)).toEqual([UNRATED]);
      // What can be spent starts from the held money, which is unknown while one held currency has
      // no rate: no opening balance, and the currency named, not a sum that left it out.
      expect(screens.commitments.openingBalance).toBeNull();
      expect(screens.commitments.missingRates).toEqual([UNRATED]);
    });

    // The negative half: 1.125 KWD at 1 is the month's only flow.
    it('on a month that ends below zero, between the two reports', () => {
      expect(screens.negativeMap.net).toBe(-1.13);
      expect(screens.negativeMonthly.summary.difference).toBeCloseTo(-1.13, 10);
    });

    // B2 so far: the cash-flow map answers no total (never a partial one); the other screens
    // below still leave the currency out and name it, and move one module at a time.
    it('on leaving out a currency that has no rate, and naming it', () => {
      expect(screens.unratedMap.expense.total).toBeNull();
      expect(screens.unratedMap.income.total).toBeNull();
      expect(screens.unratedMap.net).toBeNull();
      expect(screens.unratedMap.missing).toEqual([{ currency: UNRATED, firstDay: `${UNRATED_MONTH}-16` }]);
      expect(screens.unratedMap.missingRates).toEqual([UNRATED]);
      expect(screens.unratedMonthly.summary.totalExpense).toBeNull();
      expect(screens.unratedMonthly.summary.totalIncome).toBeNull();
      expect(screens.unratedTopCategories.totals.expense).toBeNull();
      const travel = (screens.unratedBudgets.data ?? screens.unratedBudgets).find(
        (entry: { name: string }) => entry.name === 'Travel limit',
      );
      // The budget's spending and share are unknown, not a smaller sum that reads as room.
      expect(travel.spentAmount).toBeNull();
      expect(travel.percentUsed).toBeNull();
      expect(travel.missing).toEqual([{ currency: UNRATED, firstDay: `${UNRATED_MONTH}-16` }]);
      // The goal's flow tells the same story as the budget card: unknown, never a smaller sum.
      const goalTravel = screens.unratedGoalFlow.budgets.find(
        (entry: { name: string }) => entry.name === 'Travel limit',
      );
      expect(goalTravel.actualMonthly).toBeNull();
      // The sankey nodes say the same: the goal and the budget hold a part, not a figure.
      const flowNodes = screens.unratedGoalFlow.nodes as Array<{ id: string; incomplete?: boolean }>;
      expect(flowNodes.find(node => node.id.startsWith('goal:'))?.incomplete).toBe(true);
      expect(flowNodes.find(node => node.id.startsWith('budget:'))?.incomplete).toBe(true);
      expect(goalTravel.percentUsed).toBeNull();
      expect(screens.unratedGoalFlow.actualTotal).toBeNull();
      expect(screens.unratedGoalFlow.variance).toBeNull();
      expect(screens.unratedGoalFlow.missing).toEqual(travel.missing);
      // The cash flow map marks the category holding the unrated spend as a part, not a figure.
      const mapTravel = screens.unratedMap.expense.categories.find(
        (entry: { id: string }) => entry.id === fixture.categories.travel,
      );
      expect(mapTravel.incomplete).toBe(true);
      expect(
        screens.unratedMap.expense.categories.filter(
          (entry: { incomplete?: boolean }) => entry.incomplete,
        ),
      ).toHaveLength(1);
      expect(screens.unratedSpendFlow.total).toBeNull();
      expect(screens.unratedSpendFlow.missing).toEqual([
        { currency: UNRATED, firstDay: `${UNRATED_MONTH}-16` },
      ]);
      expect(screens.unratedTopCategories.totals.net).toBeNull();
      // Each row follows the same rule as the total: the entry that holds the unrated spend is
      // unknown, and no share is told against a total that is not known.
      const travelRow = screens.unratedTopCategories.categories.find(
        (entry: { id: string }) => entry.id === fixture.categories.travel,
      );
      expect(travelRow.amount).toBeNull();
      expect(
        screens.unratedTopCategories.categories.every(
          (entry: { percentage: number | null }) => entry.percentage === null,
        ),
      ).toBe(true);
      expect(screens.unratedMonthly.comparison.currentPeriod.expense).toBeNull();
      expect(screens.unratedMonthly.missingRates).toEqual([UNRATED]);
      expect(screens.unratedDashboard.snapshot.expense30d).toBeNull();
      expect(screens.unratedDashboard.snapshot.income30d).toBeNull();
      expect(screens.unratedDashboard.snapshot.missing).toEqual([
        { currency: UNRATED, firstDay: `${UNRATED_MONTH}-16` },
      ]);
      expect(screens.unratedDashboard.snapshot.netFlow30d).toBeNull();
      expect(screens.unratedDashboard.snapshot.notCountedRates).toEqual([UNRATED]);
    });

    // Each row converted at its own day's rate and rounded on its own, then added: the cash flow
    // map did it per row, spend flow and the dashboard now do it per distinct amount and count.
    // By hand, the six spending rows at their day's rate: 1.005, 2.675, 3.015 (1.005 KWD at 3),
    // 0.625, 10.10, 1.125, each rounded half away from zero: 1.01 + 2.68 + 3.02 + 0.63 + 10.10 +
    // 1.13 = 17.56. (Math.round, before B7, read them as 1.00 and 3.01 and gave 18.55.)
    it('on the month’s spending, income and the net below zero', () => {
      expect(screens.cashFlowMap.expense.total).toBe(17.56);
      expect(screens.spendFlow.total).toBe(17.56);
      expect(screens.dashboardMonth.snapshot.expense30d).toBe(17.56);
      expect(screens.cashFlowMap.income.total).toBe(2000);
      expect(screens.dashboardMonth.snapshot.income30d).toBe(2000);
      expect(screens.negativeMap.net).toBe(-1.13);
      expect(screens.negativeDashboard.snapshot.netFlow30d).toBe(-1.13);
    });

    // One day's spending: each row on its own,
    // then added and rounded once: 1.01 + 2.68 + 1.13 + 0.63 = 5.45.
    it('on one day’s spending', () => {
      const day = (rows: any[]) => rows.find(row => row.date === `${LAST_MONTH}-04`).expense;
      expect(day(screens.monthly.dailyTrends)).toBe(5.45);
      expect(day(screens.dashboardMonth.cashFlow)).toBe(5.45);
    });

    // A category with a refund: the refund is income under that category, not part of what the
    // category cost. Top categories, the category page and spend flow all say 17.42 for Food
    // , and each type's entries add up to that type's total.
    it('on a category with a refund', () => {
      const entries: any[] = screens.topCategories.categories;
      const food = entries.find(item => item.name.startsWith('Food') && item.type === 'expense');
      expect(food.amount).toBe(16.43);
      expect(lastMonthOf(screens.food)).toBe(16.43);
      const total = (type: string) =>
        Math.round(
          entries.filter(item => item.type === type).reduce((sum, item) => sum + item.amount, 0) *
            100,
        ) / 100;
      expect(total('expense')).toBe(screens.topCategories.totals.expense);
      expect(total('income')).toBe(screens.topCategories.totals.income);
    });

    // The dashboard's own top lists give what the report gives for the same month.
    it('on the dashboard’s top categories and merchants against the report', () => {
      const lists = screens.dashboardMonth;
      for (const name of ['Food', 'Travel']) {
        const spent = screens.topCategories.categories.filter(
          (item: any) => item.type === 'expense',
        );
        expect(named<any>(lists.topCategories, name).amount).toBe(named<any>(spent, name).amount);
      }
      const payee = screens.topCategories.counterparties.find((item: any) => item.type === 'expense');
      expect(lists.topMerchants[0].amount).toBe(payee.amount);
    });

    // A month whose only Food row is a 2 EUR refund: spending is −2 on every screen, even where a
    // chart cannot draw a negative bar.
    it('on a month where the refund is the only spending', () => {
      expect(screens.refundMap.expense.total).toBe(-2);
      expect(screens.refundMap.net).toBe(-2 * -1);
      expect(screens.refundSpendFlow.total).toBe(-2);
      expect(screens.refundTopCategories.totals.expense).toBe(-2);
      expect(screens.refundMonthly.summary.totalExpense).toBe(-2);
      expect(screens.refundDashboard.snapshot.expense30d).toBe(-2);
      expect(monthOf(screens.food, REFUND_MONTH)).toBe(-2);
      expect(screens.refundMap.income.total).toBe(0);
    });

    // A month of rows that only some columns and filters tell apart: 10 plain, 20 with no amount
    // column, 25 whose amount says 30, and left out by every screen: 5 unconfirmed, 7 pending, 9 a
    // duplicate. What a row moved is its debit (an income's credit), so 10 + 20 + 25 = 55.
    it('on rows with no amount, an amount unlike the debit, or not counted', () => {
      expect(screens.oddMap.expense.total).toBe(55);
      expect(screens.oddSpendFlow.total).toBe(55);
      expect(screens.oddTopCategories.totals.expense).toBe(55);
      expect(screens.oddMonthly.summary.totalExpense).toBe(55);
      expect(screens.oddDashboard.snapshot.expense30d).toBe(55);
      expect(monthOf(screens.food, ODD_MONTH)).toBe(55);
    });

    // The Top categories, payees and spenders tables read the same rows as the reports, each row
    // at its own day's rate and rounded on its own: so their totals are the report's, whichever way
    // the rows are grouped, and a sum of the rows is the total.
    describe('on the Top tables (one endpoint, three groupings)', () => {
      const GROUPS = ['category', 'payee', 'statement'] as const;
      const top = (groupBy: string, type: string, month: string, end: string, extra = '') =>
        fixture.get(
          `/reports/top-leaderboard?groupBy=${groupBy}&type=${type}&dateFrom=${month}-01&dateTo=${end}${extra}`,
        );

      it('add up to the reports for the month, whatever the grouping', async () => {
        for (const groupBy of GROUPS) {
          const spend = await top(groupBy, 'expense', LAST_MONTH, LAST_MONTH_END);
          const income = await top(groupBy, 'income', LAST_MONTH, LAST_MONTH_END);
          expect(spend.totals.total).toBe(17.56);
          expect(spend.totals.total).toBe(screens.cashFlowMap.expense.total);
          expect(spend.totals.total).toBe(screens.spendFlow.total);
          expect(spend.totals.total).toBe(screens.dashboardMonth.snapshot.expense30d);
          expect(spend.totals.total).toBeCloseTo(screens.topCategories.totals.expense, 10);
          expect(income.totals.total).toBe(2000);
          expect(income.totals.total).toBe(screens.dashboardMonth.snapshot.income30d);
          // The rows add up to the total, to the cent.
          expect(Math.round(spend.rows.reduce((sum: number, row: any) => sum + row.total, 0) * 100) / 100)
            .toBe(spend.totals.total);
          expect(spend.missing).toEqual([]);
          expect(spend.currency).toBe(BASE);
        }
      });

      // A category is one row per channel the money came through (a manual expense with no file
      // is manual, the refund typed in as a bank row), as the table always split it.
      it('split a category by channel and net its refund, to what the report says', async () => {
        const spend = await top('category', 'expense', LAST_MONTH, LAST_MONTH_END);
        const food = spend.rows.filter((row: any) => row.label.startsWith('Food '));
        expect(food.map((row: any) => [row.sourceChannel, row.total, row.count])).toEqual([
          ['manual', 17.44, 5],
          ['bank', -1.01, 1],
        ]);
        const sum = food.reduce((total: number, row: any) => total + row.total, 0);
        expect(Math.round(sum * 100) / 100).toBe(16.43);
        expect(Math.round(sum * 100) / 100).toBe(lastMonthOf(screens.food));
        // Money in does not count among income twice: the refund is not in the income table.
        const income = await top('category', 'income', LAST_MONTH, LAST_MONTH_END);
        expect(income.rows.map((row: any) => row.label.split(' ')[0])).toEqual(['Salary']);
      });

      it('count a statement once and leave a transfer, an unconfirmed row and a duplicate out', async () => {
        const odd = await top('statement', 'expense', ODD_MONTH, ODD_MONTH_END);
        expect(odd.totals.total).toBe(55);
        expect(odd.count).toBe(3);
        const oddByPayee = await top('payee', 'expense', ODD_MONTH, ODD_MONTH_END);
        expect(oddByPayee.rows[0]).toMatchObject({ label: 'ACME Store', count: 3, total: 55 });
        // The 200 EUR move between own accounts and the 77 left out of budgets are in no table.
        const month = await top('payee', 'expense', LAST_MONTH, LAST_MONTH_END);
        expect(month.totals.total).toBe(17.56);
      });

      it('are negative for a month whose only spending is a refund, and empty for income', async () => {
        for (const groupBy of GROUPS) {
          const spend = await top(groupBy, 'expense', REFUND_MONTH, REFUND_MONTH_END);
          expect(spend.totals.total).toBe(-2);
          expect(spend.totals.total).toBe(screens.refundTopCategories.totals.expense);
          expect(spend.totals.total).toBe(screens.refundDashboard.snapshot.expense30d);
          const income = await top(groupBy, 'income', REFUND_MONTH, REFUND_MONTH_END);
          expect(income.totals.total).toBe(0);
          expect(income.count).toBe(0);
        }
      });

      it('give no total, and name the first day, for a currency with no rate; the count stays', async () => {
        for (const groupBy of GROUPS) {
          const spend = await top(groupBy, 'expense', UNRATED_MONTH, UNRATED_MONTH_END);
          expect(spend.totals).toBeNull();
          expect(spend.comparison).toBeNull();
          expect(spend.rows).toEqual([]);
          expect(spend.count).toBe(1);
          expect(spend.missing).toEqual([{ currency: UNRATED, firstDay: `${UNRATED_MONTH}-16` }]);
        }
        expect(screens.unratedTopCategories.totals.expense).toBeNull();
      });

      it('keep a known total when only the month before it has a currency with no rate', async () => {
        const spend = await top('category', 'expense', NEGATIVE_MONTH, NEGATIVE_MONTH_END);
        // The month before is the one with the unrated 500: its own converter nulls the change only.
        expect(spend.totals.total).toBe(1.13);
        expect(spend.totals.total).toBe(-screens.negativeMap.net);
        expect(spend.totals.total).toBe(screens.negativeDashboard.snapshot.expense30d);
        expect(spend.missing).toEqual([]);
        expect(spend.comparison).toBeNull();
      });

      it('compare the month with the one before, in rounded money', async () => {
        const spend = await top('payee', 'expense', LAST_MONTH, LAST_MONTH_END);
        // The month before last has only the 1.125 KWD travel row: 1.13.
        expect(spend.comparison.total).toEqual({
          delta: 16.43,
          percentage: 1454,
          trend: 'up',
        });
        expect(spend.comparison.operations.delta).toBe(spend.totals.operations - 1);
      });

      it('list the operations behind one row, newest first, in the currency they were booked in', async () => {
        const spend = await top('category', 'expense', LAST_MONTH, LAST_MONTH_END);
        const [food, refunds] = spend.rows.filter((row: any) => row.label.startsWith('Food '));
        const drill = (row: any) =>
          top('category', 'expense', LAST_MONTH, LAST_MONTH_END, `&rowId=${encodeURIComponent(row.id)}`);
        const bought = (await drill(food)).records;
        expect(bought).toHaveLength(5);
        expect(bought.map((record: any) => record.date)).toEqual(
          [...bought.map((record: any) => record.date)].sort().reverse(),
        );
        expect(bought.map((record: any) => record.currency).sort()).toEqual([
          'EUR',
          'JPY',
          'KWD',
          'KWD',
          'KWD',
        ]);
        // A refund is negative, in the currency it came back in.
        expect((await drill(refunds)).records).toEqual([
          expect.objectContaining({ amount: -0.335, currency: 'KWD', date: `${LAST_MONTH}-16` }),
        ]);
        // Without a row id nothing is listed.
        expect(spend.records).toEqual([]);
      });
    });

    // A budget adds the category's rows one by one at their day's rate, as the category page does.
    it('on a budget against the category it watches', () => {
      const list = screens.budgets.data ?? screens.budgets;
      const budget = (Array.isArray(list) ? list : list.budgets).find(
        (entry: { name: string }) => entry.name === 'Food limit',
      );
      // The same figure as the category page: refunds are netted on every screen.
      expect(budget.spentAmount).toBe(16.43);
    });

    // The tag page, the By tag report and the habit view read the same rows at their day's rate.
    it('on a tag between its page and the By tag report', () => {
      const month = screens.tagSummary.months?.find(
        (entry: { month: string }) => entry.month === LAST_MONTH,
      );
      const node = screens.tagFlow.nodes.find((entry: any) => entry.kind === 'tag');
      expect(month.amount).toBe(16.43);
      expect(node.amount).toBe(16.43);
      expect(month.amount).toBe(lastMonthOf(screens.food));
    });

    it('on a goal', () => {
      const { goalFlow: flow, goalPlan: plan, cashFlowMap } = screens;
      // The flow adds the Food rows as the category page does, down to the merchant.
      expect(flow.actualTotal).toBe(lastMonthOf(screens.food));
      expect(flow.budgets[0].actualMonthly).toBe(lastMonthOf(screens.food));
      expect(flow.nodes.every((node: any) => node.kind === 'budget' || node.actual === flow.actualTotal)).toBe(true);
      // The plan's income is the report's, averaged over its history window.
      expect(plan.capacity.income).toBeCloseTo(cashFlowMap.income.total / 3, 0);
    });

    it('on a habit', () => {
      const [habit] = screens.habits;
      expect(habit.thisMonth).toBe(lastMonthOf(screens.food));
      expect(habit.months.find((entry: { month: string }) => entry.month === ODD_MONTH).amount).toBe(
        monthOf(screens.food, ODD_MONTH),
      );
    });

    // A payee's page and the payees overview add the same rows the reports do.
    it('on a payee’s months and the payees overview', () => {
      const month = (summary: any, key: string) =>
        summary.months.find((entry: { month: string }) => entry.month === key).spent;
      expect(month(screens.payeeSummary, LAST_MONTH)).toBe(screens.cashFlowMap.expense.total);
      expect(month(screens.payeeSummary, NEGATIVE_MONTH)).toBe(
        Math.abs(screens.negativeMap.net),
      );
      expect(screens.payeesOverview.totalAmount).toBeCloseTo(
        screens.payeeSummary.spentLastYear,
        10,
      );
    });

    // The parts add up to the total they are shown under (the point of rounding row by row).
    it('on parts equal to the whole in spend flow', () => {
      const flow = screens.spendFlow;
      const sum = (items: Array<{ amount: number }>) =>
        Math.round(items.reduce((total, item) => total + item.amount, 0) * 100) / 100;
      const categories = flow.nodes.filter((node: any) => node.kind === 'category');
      expect(sum(categories)).toBe(flow.total);
      const merchants = flow.nodes.filter((node: any) => node.kind === 'merchant');
      expect(sum(merchants)).toBe(flow.total);
    });
  });

  /**
   * Each pair says what the approved rule (each row rounded half away from
   * zero in the target currency, then summed) makes of it.
   */

  // The way out of a dash: a manual rate from the earliest missing day brings the total back.
  it('shows the total again once a rate covers the earliest missing day', async () => {
    const before = await fixture.get(urls.unratedMap());
    expect(before.expense.total).toBeNull();
    const [{ currency, firstDay }] = before.missing;
    await fixture.post('/exchange-rates/manual', { from: currency, to: BASE, rate: 0.5, date: firstDay });
    const after = await fixture.get(urls.unratedMap());
    expect(after.missing).toEqual([]);
    // 500 ZZM at 0.5.
    expect(after.expense.total).toBe(250);
    // The cached monthly report and the dashboard month are read again, not served as they were.
    const monthlyAfter = await fixture.get(urls.unratedMonthly());
    expect(monthlyAfter.missingRates).toEqual([]);
    expect(monthlyAfter.summary.totalExpense).toBe(250);
    const dashboardAfter = await fixture.get(urls.unratedDashboard());
    expect(dashboardAfter.snapshot.expense30d).toBe(250);
    const budgetsAfter = await fixture.get(urls.unratedBudgets());
    const travelAfter = (budgetsAfter.data ?? budgetsAfter).find(
      (entry: { name: string }) => entry.name === 'Travel limit',
    );
    expect(travelAfter.missing).toEqual([]);
    expect(travelAfter.spentAmount).toBe(250);
    expect(travelAfter.percentUsed).toBe(62.5);
    const goalFlowAfter = await fixture.get(urls.unratedGoalFlow());
    expect(goalFlowAfter.missing).toEqual([]);
    expect(
      goalFlowAfter.budgets.find((entry: { name: string }) => entry.name === 'Travel limit')
        .actualMonthly,
    ).toBe(travelAfter.spentAmount);
    const mapAfter = await fixture.get(urls.unratedMap());
    expect(
      mapAfter.expense.categories.some((entry: { incomplete?: boolean }) => entry.incomplete),
    ).toBe(false);
    const flowAfter = await fixture.get(urls.unratedSpendFlow());
    expect(flowAfter.missing).toEqual([]);
    expect(flowAfter.total).toBe(250);
    const topAfter = await fixture.get(urls.unratedTopCategories());
    expect(topAfter.missingRates).toEqual([]);
    expect(topAfter.totals.expense).toBe(250);
    const leaderboardAfter = await fixture.get(
      `/reports/top-leaderboard?groupBy=category&type=expense&dateFrom=${UNRATED_MONTH}-01&dateTo=${UNRATED_MONTH_END}`,
    );
    expect(leaderboardAfter.missing).toEqual([]);
    expect(leaderboardAfter.totals.total).toBe(250);
    expect(leaderboardAfter.rows.map((row: any) => row.total)).toEqual([250]);
    expect(
      topAfter.categories.find((entry: { id: string }) => entry.id === fixture.categories.travel).amount,
    ).toBe(250);
    expect(after.income.total).toBe(0);

    // The accounts: the 500 ZZM booked to no account is minus 250 at the rate, so every figure that
    // held 3233.59 now agrees on 2983.59, and the chart ends where its headline is.
    const [walletSummary, balanceSheet, netWorth, dashboard] = await Promise.all([
      fixture.get('/wallets/summary'),
      fixture.get('/reports/balance/sheet'),
      fixture.get('/reports/net-worth?range=90d'),
      fixture.get('/dashboard'),
    ]);
    expect(walletSummary.assets).toBe(2983.59);
    expect(walletSummary.unconverted).toEqual([]);
    expect(balanceSheet.assets.total).toBe(2983.59);
    expect(balanceSheet.isBalanced).toBe(true);
    expect(netWorth.current).toBe(2983.59);
    expect(netWorth.series[netWorth.series.length - 1].value).toBe(netWorth.current);
    expect(dashboard.snapshot.totalBalance).toBe(2983.59);
  });

  // A row with no currency code is in the workspace currency (not the installation's USD): one on
  // an account and one on none, 100 and 50 EUR in a EUR workspace, read alike by every balance.
  describe('rows with no currency code', () => {
    const blankEmail = `money-blank-${Date.now()}@example.com`;
    let blank: Awaited<ReturnType<typeof seedFlowsFixture>>;

    beforeAll(async () => {
      blank = await seedFlowsFixture(app, dataSource, blankEmail);
      await dataSource.query('DELETE FROM transactions WHERE workspace_id = $1', [
        blank.owner.workspaceId,
      ]);
      const [wallet] = await dataSource.query(
        'SELECT id FROM wallets WHERE workspace_id = $1 LIMIT 1',
        [blank.owner.workspaceId],
      );
      await dataSource.query(
        `INSERT INTO transactions
           (transaction_date, counterparty_name, payment_purpose, transaction_type, workspace_id,
            amount, credit, currency, wallet_id, is_verified)
         VALUES (now()::date - 1, 'Example Employer', 'Blank', 'income', $1, 100, 100, '', $2, true),
                (now()::date - 1, 'Example Employer', 'Blank', 'income', $1, 50, 50, '', NULL, true)`,
        [blank.owner.workspaceId, wallet.id],
      );
    });

    afterAll(async () => {
      await dataSource.query('DELETE FROM transactions WHERE workspace_id = $1', [
        blank.owner.workspaceId,
      ]);
      await deleteUserByEmail(dataSource, blankEmail);
    });

    it('count in the workspace currency on the accounts, the sheet, net worth and the dashboard', async () => {
      const [walletSummary, balanceSheet, netWorth, dashboard] = await Promise.all([
        blank.get('/wallets/summary'),
        blank.get('/reports/balance/sheet'),
        blank.get('/reports/net-worth?range=90d'),
        blank.get('/dashboard'),
      ]);
      expect(walletSummary.assets).toBe(150);
      expect(balanceSheet.assets.total).toBe(150);
      expect(netWorth.current).toBe(150);
      expect(netWorth.series[netWorth.series.length - 1].value).toBe(150);
      expect(dashboard.snapshot.totalBalance).toBe(150);
      for (const named of [
        walletSummary.unconverted,
        balanceSheet.missingRates,
        netWorth.missingRates,
        dashboard.snapshot.missingRates,
        netWorth.missing,
        balanceSheet.missing,
      ]) {
        expect(named ?? []).not.toContain('');
        expect(JSON.stringify(named ?? [])).not.toContain('"currency":""');
      }
      expect(walletSummary.unconverted).toEqual([]);
    });
  });

  // The figures outside the reports read the same definition: a refund lowers spending instead of
  // counting as income, and a row with no debit or credit side counts its amount.
  describe('outside the reports', () => {
    const flowsEmail = `money-flows-${Date.now()}@example.com`;
    let flows: Awaited<ReturnType<typeof seedFlowsFixture>>;
    let lastMonthMap: any;
    let windowMap: any;
    const since = () => {
      const [year, month] = LAST_MONTH.split('-').map(Number);
      return new Date(Date.UTC(year, month - 3, 1)).toISOString().slice(0, 10);
    };

    beforeAll(async () => {
      flows = await seedFlowsFixture(app, dataSource, flowsEmail);
      lastMonthMap = await flows.get(`/reports/cash-flow-map?${range}`);
      windowMap = await flows.get(
        `/reports/cash-flow-map?dateFrom=${since()}&dateTo=${LAST_MONTH_END}`,
      );
    });

    afterAll(async () => {
      await dataSource.query('DELETE FROM transactions WHERE workspace_id = $1', [
        flows.owner.workspaceId,
      ]);
      await deleteUserByEmail(dataSource, flowsEmail);
    });

    it('on the reports themselves', async () => {
      const monthlyReport = await flows.get(monthly(LAST_MONTH));
      expect(monthlyReport.summary.totalExpense).toBe(SPENT);
      expect(monthlyReport.summary.totalIncome).toBe(SALARY);
      expect(lastMonthMap.expense.total).toBe(SPENT);
      expect(lastMonthMap.income.total).toBe(SALARY);
      expect(windowMap.income.total).toBe(3 * SALARY);
    });

    it('on the forecast’s averages, paydays, everyday spending and card hold', async () => {
      const forecast = await flows.get('/forecast?days=30');
      expect(forecast.monthlyIncome).toBe(windowMap.income.total / 3);
      expect(forecast.monthlyExpense).toBe(windowMap.expense.total / 3);
      expect(forecast.irregularIncomeMonthly).toBe(0);
      expect(forecast.recurringIncome.map((income: any) => income.amount)).toEqual([SALARY]);
      // 132 / 3 less the linked charge's 12 / 3: the charge comes out as it went in.
      expect(forecast.everydayMonthly).toBe(40);
      const hold = forecast.events.find((event: any) => event.kind === 'pending');
      expect(hold.amount).toBe(-10);
    });

    it('on the paycheck plan’s payer and the salary that starts the pay period', async () => {
      const plan = await flows.get('/forecast/paychecks');
      expect(plan.streams.map((stream: any) => stream.amount)).toEqual([SALARY]);
      const periods = await flows.get('/pay-periods');
      expect(periods.salary?.dayOfMonth).toBe(2);
    });

    it('on which payer starts the pay period', async () => {
      // A smaller payer with a credit side: it wins only where the salary reads as nothing.
      const email = `money-payers-${Date.now()}@example.com`;
      const payers = await seedFlowsFixture(app, dataSource, email);
      await dataSource.query(
        `INSERT INTO transactions
           (transaction_date, counterparty_name, payment_purpose, transaction_type, workspace_id,
            amount, credit, currency, category_id, is_verified)
         SELECT (date_trunc('month', now()) - make_interval(months => back))::date + 14,
                'Example Side Job', 'Flow', 'income', $1, 100, 100, 'EUR', $2, true
         FROM generate_series(1, 3) AS back`,
        [payers.owner.workspaceId, payers.categories.salary],
      );
      try {
        expect((await payers.get('/pay-periods')).salary?.dayOfMonth).toBe(2);
      } finally {
        await dataSource.query('DELETE FROM transactions WHERE workspace_id = $1', [
          payers.owner.workspaceId,
        ]);
        await deleteUserByEmail(dataSource, email);
      }
    });

    it('on the statements summary', async () => {
      const summary = await flows.get('/reports/statements/summary?days=200');
      expect(summary.totals.income).toBe(windowMap.income.total);
      expect(summary.totals.expense).toBe(windowMap.expense.total);
      const refund = summary.recent.find((entry: any) => Math.abs(entry.amount) === 30);
      expect(refund.amount).toBe(30);
    });

    it('on a generated report', async () => {
      const preview = await flows.post(
        '/reports/preview',
        { templateId: 'pnl', dateFrom: `${LAST_MONTH}-01`, dateTo: LAST_MONTH_END, format: 'csv' },
        201,
      );
      const cells = JSON.stringify([preview.sections, preview.footer]);
      expect(cells).toContain(String(SPENT));
      expect(cells).toContain(String(SALARY));
      expect(cells).toContain(String(SALARY - SPENT));
    });

    it('on the All transactions category pie', async () => {
      const overview = await flows.get(`/transactions/overview?${range}`);
      const slice = overview.categories.find((entry: any) => entry.name.startsWith('Food '));
      expect(slice.value).toBe(120);
    });

    it('on the dashboard’s day tooltips and recent rows', async () => {
      const { entries } = await flows.get(`/dashboard/cash-flow/entries?month=${LAST_MONTH}`);
      const sum = (kind: string) =>
        entries
          .filter((entry: any) => entry.kind === kind)
          .reduce((total: number, entry: any) => total + entry.amount, 0);
      expect(sum('expense')).toBe(lastMonthMap.expense.total);
      expect(sum('income')).toBe(lastMonthMap.income.total);
      const dashboard = await flows.get(`/dashboard?range=month&date=${LAST_MONTH_END}`);
      const recent = dashboard.recentTransactions.map((row: any) => row.amount);
      expect(recent).toContain(-90);
    });

    it('on the income net worth measures saving against', async () => {
      const worth = await flows.get('/reports/net-worth?range=1y');
      expect(worth.savings.income).toBe(windowMap.income.total);
    });
  });
});
