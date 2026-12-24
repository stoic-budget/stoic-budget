import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import { Schema } from 'effect';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { periodOf, TransactionListPage, TransactionsOverview } from '../../src/contracts';
import { Transaction, TransactionType } from '../../src/entities/transaction.entity';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

interface Slice {
  key: string;
  name: string;
  value: number;
}

/**
 * The All transactions page: the pies by category, source and destination,
 * the month counts and each row's running wallet balance — within one
 * workspace, without another workspace's rows or a private row's merchant.
 */
describe('Transactions overview (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = {
    owner: `tx-overview-owner-${stamp}@example.com`,
    other: `tx-overview-other-${stamp}@example.com`,
  };
  const checking = 'Checking Account';
  const savings = 'Savings Account';
  const merchant = 'ACME Store - Wireless Buds';
  const employer = 'Example Employer Ltd';
  let owner: E2eAccount;
  let other: E2eAccount;
  let checkingId: string;
  let savingsId: string;
  const ids: Record<'coffee' | 'gadget' | 'salary' | 'out' | 'in', string> = {
    coffee: '',
    gadget: '',
    salary: '',
    out: '',
    in: '',
  };

  const as = (account: E2eAccount, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', account.workspaceId);
  const server = () => app.getHttpServer();
  const rows = () => dataSource.getRepository(Transaction);

  async function book(account: E2eAccount, amount: string, party: string, date: string) {
    const categories = await as(account, request(server()).get('/categories?type=expense')).expect(
      200,
    );
    const statement = await as(account, request(server()).post('/statements/manual-expense'))
      .field('amount', amount)
      .field('currency', 'EUR')
      .field('merchant', party)
      .field('categoryId', categories.body[0].id)
      .field('date', date);
    if (statement.status !== 201) throw new Error(JSON.stringify(statement.body));
    const listed = await as(
      account,
      request(server()).get(`/transactions?statementId=${statement.body.id}`),
    ).expect(200);
    return listed.body.data[0].id as string;
  }

  async function wallet(name: string, initialBalance: number) {
    const res = await as(owner, request(server()).post('/wallets'))
      .send({ name, currency: 'EUR', initialBalance })
      .expect(201);
    return res.body.id as string;
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);

    owner = await registerAccount(app, emails.owner, 'Member One');
    other = await registerAccount(app, emails.other, 'Member Two');
    checkingId = await wallet(checking, 1000);
    savingsId = await wallet(savings, 0);

    ids.coffee = await book(owner, '5', merchant, '2026-10-03');
    ids.gadget = await book(owner, '95', merchant, '2026-10-05');
    ids.salary = await book(owner, '2000', employer, '2026-10-10');
    ids.out = await book(owner, '300', savings, '2026-10-12');
    ids.in = await book(owner, '300', checking, '2026-10-12');
    await book(other, '777', merchant, '2026-10-04');
    await book(owner, '40', merchant, '2026-09-20');

    await rows().update([ids.coffee, ids.gadget, ids.out], { walletId: checkingId });
    const incomeCategories = await as(
      owner,
      request(server()).get('/categories?type=income'),
    ).expect(200);
    await rows().update(ids.salary, {
      walletId: checkingId,
      // In an expense category it would be a refund, not a salary.
      categoryId: incomeCategories.body[0].id,
      transactionType: TransactionType.INCOME,
      debit: null,
      credit: 2000,
      amount: 2000,
    });
    // A transfer from checking to savings, both legs.
    const pairId = '00000000-0000-4000-8000-0000000000aa';
    await rows().update(ids.out, { transferPairId: pairId });
    await rows().update(ids.in, {
      walletId: savingsId,
      transferPairId: pairId,
      transactionType: TransactionType.INCOME,
      debit: null,
      credit: 300,
      amount: 300,
    });
  });

  afterAll(async () => {
    if (dataSource) {
      for (const email of Object.values(emails)) {
        await deleteUserByEmail(dataSource, email);
      }
    }
    await app.close();
  });

  const october = '/transactions/overview?dateFrom=2026-10-01&dateTo=2026-10-31&convertTo=EUR';
  const byName = (slices: Slice[]) => Object.fromEntries(slices.map(s => [s.name, s.value]));

  it('sums the period by source and destination, a transfer once', async () => {
    const res = await as(owner, request(server()).get(october)).expect(200);
    Schema.decodeUnknownSync(TransactionsOverview)(res.body);
    expect(res.body.missing).toEqual([]);
    expect(byName(res.body.sources)).toEqual({ [checking]: 400, [employer]: 2000 });
    expect(byName(res.body.destinations)).toEqual({
      [merchant]: 100,
      [checking]: 2000,
      [savings]: 300,
    });
  });

  it('leaves transfers, income and other months out of the categories', async () => {
    const res = await as(owner, request(server()).get(october)).expect(200);
    const total = res.body.categories.reduce((sum: number, s: Slice) => sum + s.value, 0);
    // Spending only: 5 + 95. The 2,000 salary is income, not a slice beside the spending.
    expect(total).toBe(100);
    expect(res.body.income).toBe(2000);
  });

  it('takes a refund off its category instead of adding it', async () => {
    const spent = 30;
    const refunded = 10;
    const bought = await book(owner, String(spent), merchant, '2026-11-05');
    const refund = await book(owner, String(refunded), merchant, '2026-11-06');
    // Income in an expense category: a refund.
    await rows().update(refund, {
      transactionType: TransactionType.INCOME,
      debit: null,
      credit: refunded,
      amount: refunded,
    });
    try {
      const november = october
        .replace('2026-10-01', '2026-11-01')
        .replace('2026-10-31', '2026-11-30');
      const res = await as(owner, request(server()).get(november)).expect(200);
      expect(res.body.categories.map((s: Slice) => s.value)).toEqual([spent - refunded]);
      // The refund takes its share off the spending; it is not income.
      expect(res.body.income).toBe(0);
      expect(res.body.netRefunds).toEqual([]);
    } finally {
      await rows().delete([bought, refund]);
    }
  });

  it('names a currency with no rate and draws no slices', async () => {
    await rows().update(ids.coffee, { currency: 'XTS' });
    try {
      const res = await as(owner, request(server()).get(october)).expect(200);
      Schema.decodeUnknownSync(TransactionsOverview)(res.body);
      expect(res.body.missing).toEqual([{ currency: 'XTS', firstDay: '2026-10-03' }]);
      // No rate, no slices: 95 alone would read as everything the merchant took.
      expect([res.body.categories, res.body.sources, res.body.destinations]).toEqual([[], [], []]);
    } finally {
      await rows().update(ids.coffee, { currency: 'EUR' });
    }
  });

  it('counts the rows of the months up to this one, the same list whichever month is open', async () => {
    const res = await as(owner, request(server()).get(october)).expect(200);
    const count = (month: string) =>
      res.body.months.find((row: { month: string }) => row.month === month)?.count;
    expect(res.body.months[0].month).toBe(new Date().toISOString().slice(0, 7));
    expect(count('2026-10')).toBe(5);
    // September opened, so its card is listed whatever today is.
    const september = await as(
      owner,
      request(server()).get('/transactions/overview?dateFrom=2026-09-01&dateTo=2026-09-30'),
    ).expect(200);
    expect(september.body.months).toContainEqual({ month: '2026-09', count: 1 });
    const all = await as(owner, request(server()).get('/transactions/overview')).expect(200);
    expect(all.body.months.slice(0, 12)).toEqual(res.body.months.slice(0, 12));
  });

  it('answers a month at either end of the calendar with one card of its own', async () => {
    for (const [from, to] of [['0050-01-01', '0050-01-31'], ['9999-12-01', '9999-12-31']]) {
      const res = await as(owner, request(server()).get(`/transactions/overview?dateFrom=${from}&dateTo=${to}`))
        .expect(200);
      expect(res.body.months).toHaveLength(13);
      expect(res.body.months).toContainEqual({ month: from.slice(0, 7), count: 0 });
    }
  });

  it("counts the rows of an open month's own card, named the workspace's way", async () => {
    const monthStart = (day: number) =>
      as(owner, request(server()).patch(`/workspaces/${owner.workspaceId}`))
        .send({ monthStart: { kind: 'day', day } })
        .expect(200);
    await rows().update(ids.coffee, { transactionDate: new Date('2019-01-10T00:00:00.000Z') });
    try {
      const january = await as(
        owner,
        request(server()).get('/transactions/overview?dateFrom=2019-01-01&dateTo=2019-01-31'),
      ).expect(200);
      expect(january.body.months.at(-1)).toEqual({ month: '2019-01', count: 1 });

      // Months start on the 16th: 16 Dec – 15 Jan is January, as the period picker names it.
      await monthStart(16);
      const payMonth = await as(
        owner,
        request(server()).get('/transactions/overview?dateFrom=2018-12-16&dateTo=2019-01-15'),
      ).expect(200);
      expect(payMonth.body.months).toHaveLength(13);
      expect(payMonth.body.months.at(-1)).toEqual({ month: '2019-01', count: 1 });
    } finally {
      await monthStart(1);
      await rows().update(ids.coffee, { transactionDate: new Date('2026-10-03T00:00:00.000Z') });
    }
  });

  it('keeps this workspace month on top and counts each card by its own days', async () => {
    const monthStart = (day: number) =>
      as(owner, request(server()).patch(`/workspaces/${owner.workspaceId}`))
        .send({ monthStart: { kind: 'day', day } })
        .expect(200);
    // Months start on the 16th: the month on top is the period today falls in.
    const sixteenth = { monthStart: { kind: 'day' as const, day: 16 } };
    const thisMonth = periodOf(sixteenth, new Date().toISOString().slice(0, 10));
    await monthStart(16);
    try {
      const current = await as(owner, request(server()).get('/transactions/overview')).expect(200);
      // October is 16 September – 15 October: the five October rows and the 20 September one.
      const older = await as(
        owner,
        request(server()).get('/transactions/overview?dateFrom=2026-09-16&dateTo=2026-10-15'),
      ).expect(200);
      expect(older.body.months[0].month).toBe(thisMonth);
      expect(older.body.months.slice(0, 12)).toEqual(current.body.months.slice(0, 12));
      const count = (month: string) =>
        older.body.months.find((row: { month: string }) => row.month === month)?.count;
      expect(count('2026-10')).toBe(6);
      // September (16 Aug – 15 Sep) opened, so its card is listed whatever today is.
      const september = await as(
        owner,
        request(server()).get('/transactions/overview?dateFrom=2026-08-16&dateTo=2026-09-15'),
      ).expect(200);
      expect(september.body.months).toContainEqual({ month: '2026-09', count: 0 });
    } finally {
      await monthStart(1);
    }
  });

  it("shows another workspace's rows to nobody", async () => {
    const res = await as(other, request(server()).get(october)).expect(200);
    expect(res.body.months).toContainEqual({ month: '2026-10', count: 1 });
    expect(byName(res.body.destinations)).toEqual({ [merchant]: 777 });
  });

  it("hides a private row's merchant from the pies, not its amount", async () => {
    await rows().update(ids.gadget, { isPrivate: true, ownerMemberId: null });
    try {
      const res = await as(owner, request(server()).get(october)).expect(200);
      expect(byName(res.body.destinations)).toMatchObject({ [merchant]: 5, '—': 95 });
    } finally {
      await rows().update(ids.gadget, { isPrivate: false });
    }
  });

  it('runs each wallet balance from its opening balance', async () => {
    const res = await as(
      owner,
      request(server()).get('/transactions?startDate=2026-10-01&endDate=2026-10-31&running_balance=1'),
    ).expect(200);
    Schema.decodeUnknownSync(TransactionListPage)(res.body);
    const byId = Object.fromEntries(
      res.body.data.map((row: { id: string; runningBalance: string | null }) => [
        row.id,
        row.runningBalance,
      ]),
    );
    expect(byId[ids.coffee]).toBe('995.00');
    expect(byId[ids.gadget]).toBe('900.00');
    expect(byId[ids.salary]).toBe('2900.00');
    expect(byId[ids.out]).toBe('2600.00');
    expect(byId[ids.in]).toBe('300.00');
    const outgoing = res.body.data.find((row: { id: string }) => row.id === ids.out);
    expect(outgoing.transferPairWallet).toEqual({ id: savingsId, name: savings });
  });
});
