import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * Money paid back for part of an expense counts under the expense's payee in every list by payee,
 * as it does under the expense's category: it nets against the purchase, the shares add up to 100%
 * and the person who paid back is never ranked as a negative spender (#1813). Another member's
 * private expense keeps its merchant to itself, and another workspace sees none of it.
 */
describe('Repayments in the lists by payee (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = {
    owner: `repaid-payee-owner-${stamp}@example.com`,
    partner: `repaid-payee-partner-${stamp}@example.com`,
    other: `repaid-payee-other-${stamp}@example.com`,
  };
  let owner: E2eAccount;
  let partner: E2eAccount;
  let other: E2eAccount;
  const server = () => app.getHttpServer();
  const as = (account: E2eAccount, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', account.workspaceId);
  const get = async (account: E2eAccount, url: string) =>
    (await as(account, request(server()).get(url)).expect(200)).body;

  const store = 'ACME Store';
  const repayer = 'Member One';
  const spent = 100;
  const paidBack = 60;
  const net = spent - paidBack;
  const march = { month: '2026-03', from: '2026-03-01', to: '2026-03-31' };
  const april = { month: '2026-04', from: '2026-04-01', to: '2026-04-30' };
  const secretStore = 'Example Jeweller';
  const otherShop = 'Other Workspace Shop';
  const may = { from: '2026-05-01', to: '2026-05-31' };
  /** A day this many days back: the payee card covers the last twelve months to today. */
  const daysAgo = (days: number) =>
    new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const recent = { store: 'ACME Hardware', repayer: 'Member Four', spent: 80, paidBack: 30 };
  let categories = 0;
  const ids = { recentStore: '', recentRepayer: '' };
  const payeeOf = async (transactionId: string): Promise<string> =>
    (await dataSource.query('SELECT payee_id FROM transactions WHERE id = $1', [transactionId]))[0]
      .payee_id;

  async function book(
    account: E2eAccount,
    merchant: string,
    amount: number,
    date: string,
  ): Promise<string> {
    const category = await as(account, request(server()).post('/categories'))
      .send({ name: `Shopping ${stamp} ${++categories}`, type: 'expense' })
      .expect(201);
    const statement = await as(account, request(server()).post('/statements/manual-expense'))
      .field('amount', String(amount))
      .field('currency', 'EUR')
      .field('merchant', merchant)
      .field('categoryId', category.body.id)
      .field('date', date)
      .expect(201);
    const listed = await as(
      account,
      request(server()).get(`/transactions?statementId=${statement.body.id}`),
    ).expect(200);
    const id = listed.body.data[0].id as string;
    await dataSource.query('UPDATE transactions SET is_verified = true WHERE id = $1', [id]);
    return id;
  }

  /** Money in from `merchant`: booked like an expense, then turned into income. */
  async function bookIncome(merchant: string, amount: number, date: string): Promise<string> {
    const id = await book(owner, merchant, amount, date);
    await dataSource.query(
      `UPDATE transactions SET transaction_type = 'income', credit = $2, debit = NULL WHERE id = $1`,
      [id, amount],
    );
    return id;
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, emails.owner, 'Member One');
    partner = await registerAccount(app, emails.partner, 'Member Two');
    other = await registerAccount(app, emails.other, 'Member Three');
    for (const account of [owner, other]) {
      await as(account, request(server()).patch(`/workspaces/${account.workspaceId}`))
        .send({ currency: 'EUR' })
        .expect(200);
    }
    const invite = await as(
      owner,
      request(server()).post(`/workspaces/${owner.workspaceId}/invitations`),
    )
      .send({ email: partner.email, role: 'member', permissions: { canEditStatements: true } })
      .expect(201);
    await request(server())
      .post(`/workspaces/invitations/${invite.body.invitation.token}/accept`)
      .set('Authorization', `Bearer ${partner.token}`)
      .expect(200);
    const [{ id: partnerMemberId }] = await dataSource.query(
      'SELECT id FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
      [owner.workspaceId, partner.userId],
    );

    // March: €100 at the store, €60 of it paid back by a friend and linked to the purchase.
    const expense = await book(owner, store, spent, '2026-03-10');
    const repayment = await bookIncome(repayer, paidBack, '2026-03-12');
    await as(owner, request(server()).post(`/transactions/${repayment}/link-reimbursement`))
      .send({ expenseId: expense })
      .expect(200);

    // Within the last twelve months, for the payee cards: €80, €30 of it paid back.
    const recentExpense = await book(owner, recent.store, recent.spent, daysAgo(2));
    const recentRepayment = await bookIncome(recent.repayer, recent.paidBack, daysAgo(1));
    await as(owner, request(server()).post(`/transactions/${recentRepayment}/link-reimbursement`))
      .send({ expenseId: recentExpense })
      .expect(200);
    ids.recentStore = await payeeOf(recentExpense);
    ids.recentRepayer = await payeeOf(recentRepayment);

    // April: another member's private €50, €20 of it paid back to the owner.
    const secret = await book(owner, secretStore, 50, '2026-04-10');
    await dataSource.query(
      'UPDATE transactions SET is_private = true, owner_member_id = $2 WHERE id = $1',
      [secret, partnerMemberId],
    );
    const secretRepayment = await bookIncome(repayer, 20, '2026-04-12');
    await dataSource.query('UPDATE transactions SET reimbursement_of_id = $2 WHERE id = $1', [
      secretRepayment,
      secret,
    ]);

    const othersExpense = await book(other, otherShop, 999, '2026-03-10');
    // May: a repayment pointed straight at another workspace's expense must not take its name.
    const stray = await bookIncome('Member Five', 10, '2026-05-12');
    await dataSource.query('UPDATE transactions SET reimbursement_of_id = $2 WHERE id = $1', [
      stray,
      othersExpense,
    ]);
  });

  afterAll(async () => {
    for (const account of [owner, partner, other]) {
      await dataSource.query('DELETE FROM transactions WHERE workspace_id = $1', [
        account.workspaceId,
      ]);
    }
    for (const email of Object.values(emails)) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('Reports → Top payees: one row for the store, net of the repayment', async () => {
    const table = await get(
      owner,
      `/reports/top-leaderboard?groupBy=payee&type=expense&dateFrom=${march.from}&dateTo=${march.to}`,
    );
    expect(table.rows.map((row: any) => [row.label, row.total])).toEqual([[store, net]]);
    expect(table.totals.total).toBe(net);
  });

  it('dashboard Top payees (the payees overview): the store at the net, 100% of the month', async () => {
    const overview = await get(owner, `/payees/overview?month=${march.month}&direction=expense`);
    expect(overview.rows.map((row: any) => [row.name, row.amount, row.count])).toEqual([
      [store, net, 1],
    ]);
    expect(overview.totalAmount).toBe(net);
    expect(overview.withoutPayee).toBeNull();
    // Last seen is the store's own purchase, not the day the money came back.
    expect(overview.rows[0].lastSeen).toBe('2026-03-10');

    // Searching for the store finds it at the same figure.
    const found = await get(
      owner,
      `/payees/overview?month=${march.month}&direction=expense&search=ACME`,
    );
    expect(found.rows.map((row: any) => [row.name, row.amount])).toEqual([[store, net]]);
  });

  it('/reports/top-categories: the store is the only counterparty, at 100%', async () => {
    const report = await get(
      owner,
      `/reports/top-categories?dateFrom=${march.from}&dateTo=${march.to}`,
    );
    expect(report.counterparties.map((row: any) => [row.name, row.amount, row.percentage])).toEqual(
      [[store, net, 100]],
    );
    expect(report.totals.expense).toBe(net);
  });

  it('/reports/top-categories?counterparties= matches the payee the repayment counts under', async () => {
    const url = `/reports/top-categories?dateFrom=${march.from}&dateTo=${march.to}&counterparties=`;
    const byStore = await get(owner, `${url}${encodeURIComponent(store)}`);
    expect(byStore.counterparties.map((row: any) => [row.name, row.amount])).toEqual([
      [store, net],
    ]);
    const byRepayer = await get(owner, `${url}${encodeURIComponent(repayer)}`);
    expect(byRepayer.counterparties).toEqual([]);
    expect(byRepayer.totals.expense).toBe(0);
  });

  it('/reports/monthly (the Telegram monthly report): the store at the net, 100%', async () => {
    const report = await get(owner, '/reports/monthly?year=2026&month=3');
    expect(
      report.counterpartyDistribution.map((row: any) => [
        row.counterpartyName,
        row.amount,
        row.percentage,
      ]),
    ).toEqual([[store, net, 100]]);
  });

  it('the payee cards: the store nets the repayment, the person who paid back has spent nothing', async () => {
    const storeCard = await get(owner, `/payees/${ids.recentStore}/summary`);
    expect(storeCard.spentLastYear).toBe(recent.spent - recent.paidBack);
    expect(storeCard.spentCount).toBe(1);
    // The average of the payments themselves: the one purchase, not the net over it (#1688).
    expect(storeCard.averageSpent).toBe(recent.spent);

    const repayerCard = await get(owner, `/payees/${ids.recentRepayer}/summary`);
    expect(repayerCard.spentLastYear).toBe(0);
    expect(repayerCard.spentCount).toBe(0);
    expect(repayerCard.averageSpent).toBeNull();
    expect(repayerCard.months.every((month: any) => month.spent === 0)).toBe(true);
    // Its own row is still its own: listed and counted on its page.
    expect(repayerCard.count).toBe(1);
  });

  it('dashboard top merchants: the store at the net', async () => {
    const dashboard = await get(owner, `/dashboard?range=month&date=${march.to}`);
    expect(dashboard.topMerchants).toEqual([{ name: store, amount: net, count: 1 }]);
  });

  it('a repayment of another member’s private expense counts under the placeholder, naming nothing', async () => {
    const lists = [
      await get(
        owner,
        `/reports/top-leaderboard?groupBy=payee&type=expense&dateFrom=${april.from}&dateTo=${april.to}`,
      ),
      await get(owner, `/payees/overview?month=${april.month}&direction=expense`),
      await get(owner, `/reports/top-categories?dateFrom=${april.from}&dateTo=${april.to}`),
      await get(owner, `/dashboard?range=month&date=${april.to}`),
      await get(owner, '/reports/monthly?year=2026&month=4'),
    ];
    const [table, overview, report, dashboard, monthly] = lists;
    for (const list of [
      table,
      overview,
      report.counterparties,
      dashboard.topMerchants,
      monthly.counterpartyDistribution,
    ]) {
      expect(JSON.stringify(list)).not.toContain('Jeweller');
      expect(JSON.stringify(list)).not.toContain(repayer);
    }
    expect(table.rows.map((row: any) => [row.label, row.total])).toEqual([['—', 30]]);
    expect(overview.rows).toEqual([]);
    expect(overview.othersPrivate).toMatchObject({ amount: 30 });
    expect(report.counterparties.map((row: any) => [row.name, row.amount])).toEqual([['—', 30]]);
    expect(
      monthly.counterpartyDistribution.map((row: any) => [row.counterpartyName, row.amount]),
    ).toEqual([['—', 30]]);
  });

  it("a repayment pointed at another workspace's expense never takes that workspace's shop name", async () => {
    const lists = [
      await get(
        owner,
        `/reports/top-leaderboard?groupBy=payee&type=expense&dateFrom=${may.from}&dateTo=${may.to}`,
      ),
      await get(owner, '/payees/overview?month=2026-05&direction=expense'),
      await get(owner, `/reports/top-categories?dateFrom=${may.from}&dateTo=${may.to}`),
      await get(
        owner,
        `/reports/top-categories?dateFrom=${may.from}&dateTo=${may.to}&counterparties=${encodeURIComponent(otherShop)}`,
      ),
      await get(owner, `/dashboard?range=month&date=${may.to}`),
      await get(owner, '/reports/monthly?year=2026&month=5'),
    ];
    for (const list of lists) expect(JSON.stringify(list)).not.toContain(otherShop);
  });

  it('another workspace sees none of it', async () => {
    const table = await get(
      other,
      `/reports/top-leaderboard?groupBy=payee&type=expense&dateFrom=${march.from}&dateTo=${march.to}`,
    );
    expect(table.rows.map((row: any) => [row.label, row.total])).toEqual([[otherShop, 999]]);
  });
});
