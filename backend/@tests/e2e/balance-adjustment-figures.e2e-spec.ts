import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { Transaction, TransactionType } from '../../src/entities/transaction.entity';
import { Workspace } from '../../src/entities/workspace.entity';
import { ExchangeRatesService } from '../../src/modules/exchange-rates/exchange-rates.service';
import { loadSpendingHistory } from '../../src/modules/insights/analyzers/spending-history';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';
import { stubRateProviders } from './helpers/money-fixture';

/** A day `days` from today (negative: back), as the balance check takes it. */
const shift = (days: number) => {
  const day = new Date();
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
};

/**
 * A balance adjustment corrects a balance, no money moves: it is no transfer in
 * the list's totals, and Net worth names it apart from money, for every account
 * the cash and debts lines read and only for those, over the window's days.
 */
describe('Balance adjustments in the figures (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails: string[] = [];
  const accounts: E2eAccount[] = [];
  const server = () => app.getHttpServer();
  const as = (account: E2eAccount, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', account.workspaceId);

  async function fresh(tag: string) {
    const email = `balance-adjustment-${tag}-${stamp}@example.com`;
    emails.push(email);
    const account = await registerAccount(app, email, 'Member One');
    accounts.push(account);
    const currency = (await as(account, request(server()).get('/wallets/summary')).expect(200))
      .body.currency as string;
    return { account, currency };
  }

  /** A confirmed row of the account; spending below zero. */
  async function book(
    account: E2eAccount,
    walletId: string,
    currency: string,
    date: string,
    amount: number,
  ) {
    const rows = dataSource.getRepository(Transaction);
    await rows.save(
      rows.create({
        workspaceId: account.workspaceId,
        walletId,
        transactionDate: date as unknown as Date,
        counterpartyName: 'ACME Store',
        paymentPurpose: 'Purchase',
        currency,
        transactionType: amount > 0 ? TransactionType.INCOME : TransactionType.EXPENSE,
        amount: Math.abs(amount),
        credit: amount > 0 ? amount : null,
        debit: amount < 0 ? -amount : null,
        isVerified: true,
      }),
    );
  }

  /** The net worth change split by kind, and what it says was kept. */
  async function kinds(account: E2eAccount, query: string) {
    const res = await as(account, request(server()).get(`/reports/net-worth?${query}`)).expect(
      200,
    );
    return {
      kept: res.body.savings.kept as number,
      byKind: Object.fromEntries(
        (res.body.attribution.byKind as Array<{ kind: string; amount: number }>).map(row => [
          row.kind,
          row.amount,
        ]),
      ),
    };
  }

  const wallet = (account: E2eAccount, body: object) =>
    as(account, request(server()).post('/wallets'))
      .send(body)
      .expect(201)
      .then(res => res.body.id as string);
  const adjust = (account: E2eAccount, id: string, date: string, balance: number) =>
    as(account, request(server()).post(`/wallets/${id}/balance-adjustment`))
      .send({ date, balance })
      .expect(200);

  beforeAll(async () => {
    stubRateProviders();
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
  });

  afterAll(async () => {
    if (dataSource) {
      for (const account of accounts) {
        await dataSource.query('DELETE FROM transactions WHERE workspace_id = $1', [
          account.workspaceId,
        ]);
      }
      for (const email of emails) await deleteUserByEmail(dataSource, email);
    }
    await app?.close();
  });

  it('counts no adjustment among the transfers left out of the totals', async () => {
    const { account, currency } = await fresh('totals');
    const id = await wallet(account, { name: 'Everyday', type: 'checking', initialBalance: 1000 });
    await book(account, id, currency, shift(-5), -15);
    const totals = async () =>
      (await as(account, request(server()).get('/transactions/totals')).expect(200)).body;
    const before = await totals();

    await adjust(account, id, shift(-2), 685);
    const after = await totals();

    expect(after.rows).toBe(before.rows + 1);
    expect(after.transfers).toBe(0);
    expect(after.currencies).toEqual(before.currencies);
  });

  it('reads an adjustment into the window after its first day, up to its last', async () => {
    const { account, currency } = await fresh('window');
    const id = await wallet(account, { name: 'Everyday', type: 'checking', initialBalance: 1000 });
    await book(account, id, currency, shift(-20), -15);
    const day = shift(-10);
    await adjust(account, id, day, 685);

    // Booked on the window's first day: already in the opening balance.
    expect((await kinds(account, `from=${day}&to=${shift(0)}`)).byKind).toEqual({});
    expect((await kinds(account, `from=${shift(-11)}&to=${shift(0)}`)).byKind).toEqual({
      adjustment: -300,
    });
    // Booked on its last day: in the change.
    expect((await kinds(account, `from=${shift(-30)}&to=${day}`)).byKind).toEqual({
      money: -15,
      adjustment: -300,
    });
    expect((await kinds(account, `from=${shift(-30)}&to=${shift(-11)}`)).byKind).toEqual({
      money: -15,
    });
  });

  it('names a card adjustment that lowers what is owed as a rise, not as money', async () => {
    const { account, currency } = await fresh('card');
    const card = await wallet(account, { name: 'Card', type: 'credit_card', initialBalance: 0 });
    await book(account, card, currency, shift(-20), -100);
    await adjust(account, card, shift(-10), -60);

    const split = await kinds(account, 'range=30d');

    expect(split.byKind).toEqual({ money: -100, adjustment: 40 });
    expect(split.kept).toBe(-100);
  });

  it('names nothing for accounts left out of net worth or archived', async () => {
    const { account, currency } = await fresh('left-out');
    const out = await wallet(account, { name: 'Left out', type: 'checking', initialBalance: 500 });
    const gone = await wallet(account, { name: 'Archived', type: 'checking', initialBalance: 500 });
    await book(account, out, currency, shift(-20), -5);
    await adjust(account, out, shift(-10), 400);
    await adjust(account, gone, shift(-10), 450);
    await as(account, request(server()).put(`/wallets/${out}`))
      .send({ includeInNetWorth: false })
      .expect(200);
    await as(account, request(server()).put(`/wallets/${gone}`))
      .send({ isActive: false })
      .expect(200);

    expect((await kinds(account, 'range=30d')).byKind).toEqual({});
  });

  it('keeps naming an adjustment whose account was deleted, as the cash line keeps it', async () => {
    const { account, currency } = await fresh('deleted');
    const keep = await wallet(account, { name: 'Everyday', type: 'checking', initialBalance: 100 });
    const removed = await wallet(account, {
      name: 'Old account',
      type: 'checking',
      initialBalance: 1000,
    });
    await book(account, keep, currency, shift(-20), -15);
    await adjust(account, removed, shift(-10), 700);
    const before = await kinds(account, 'range=30d');

    await as(account, request(server()).delete(`/wallets/${removed}`)).expect(200);
    const [row] = await dataSource.query(
      "SELECT wallet_id FROM transactions WHERE workspace_id = $1 AND transfer_pair_kind = 'adjustment'",
      [account.workspaceId],
    );
    const after = await kinds(account, 'range=30d');

    expect(row.wallet_id).toBeNull();
    expect(before.byKind).toEqual({ money: -15, adjustment: -300 });
    expect(after).toEqual(before);
  });

  it('keeps naming an adjustment after its account changes currency', async () => {
    const { account } = await fresh('currency');
    await as(account, request(server()).patch(`/workspaces/${account.workspaceId}`))
      .send({ currency: 'EUR' })
      .expect(200);
    // One dollar is half a euro on every day the window reads.
    for (const date of [shift(-60), shift(-20), shift(-10), shift(0)]) {
      await as(account, request(server()).post('/exchange-rates/manual'))
        .send({ from: 'USD', to: 'EUR', rate: 0.5, date })
        .expect(201);
    }
    const id = await wallet(account, {
      name: 'Everyday',
      type: 'checking',
      initialBalance: 1000,
      currency: 'USD',
    });
    await book(account, id, 'USD', shift(-20), -15);
    await adjust(account, id, shift(-10), 685);
    const before = await kinds(account, 'range=30d');

    await as(account, request(server()).put(`/wallets/${id}`))
      .send({ currency: 'EUR' })
      .expect(200);
    const after = await kinds(account, 'range=30d');

    // $15 spent and a $300 adjustment, at half a euro each, before and after the switch.
    for (const split of [before, after]) {
      expect(Object.keys(split.byKind).sort()).toEqual(['adjustment', 'money']);
      expect(split.byKind.money).toBeCloseTo(-7.5, 2);
      expect(split.byKind.adjustment).toBeCloseTo(-150, 2);
    }
  });

  it('does not start the spending history at an adjustment', async () => {
    const { account, currency } = await fresh('history');
    const id = await wallet(account, { name: 'Everyday', type: 'checking', initialBalance: 1000 });
    const now = new Date();
    const lastMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 10));
    const twoMonthsBack = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 1));
    // Spending only from the middle of last month: no full month of history yet.
    await book(account, id, currency, lastMonth.toISOString().slice(0, 10), -40);
    const history = () =>
      loadSpendingHistory(
        {
          transactionRepository: dataSource.getRepository(Transaction),
          workspaceRepository: dataSource.getRepository(Workspace),
          exchangeRatesService: app.get(ExchangeRatesService),
        },
        account.workspaceId,
        now,
      );
    const before = await history();

    // An adjustment alone on the first day of the month before.
    await adjust(account, id, twoMonthsBack.toISOString().slice(0, 10), 1200);
    const after = await history();

    expect(before.household).toEqual([]);
    expect(after.household).toEqual(before.household);
  });
});
