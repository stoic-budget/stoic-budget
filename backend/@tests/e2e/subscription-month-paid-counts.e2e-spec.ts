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
 * "Subscriptions this month" counts a payment linked to a bank row as that row
 * counts in Spent and Reports (#1788): when the row stops counting (a suspected
 * duplicate, back in Review, its statement in the trash, left out of budgets)
 * or its amount is edited, Paid moves by what the month's report expense moves.
 */
describe('Subscription payments count as their bank rows do (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const email = `subs-paid-counts-${stamp}@example.com`;
  let owner: E2eAccount;
  let walletId: string;
  let categoryId: string;

  const PRICE = 20;
  const PAID = 15;
  const EDITED = 18;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();
  const dayOf = (date: Date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const today = new Date();
  // A finished month: the 10th of the one before this.
  const pastDay = new Date(today.getFullYear(), today.getMonth() - 1, 10);
  const monthOf = (date: Date) => dayOf(date).slice(0, 7);

  async function bookExpense(merchant: string, amount: number, date: Date) {
    const booked = await as(request(server()).post('/statements/manual-expense'))
      .field('amount', String(amount))
      .field('currency', 'USD')
      .field('merchant', merchant)
      .field('categoryId', categoryId)
      .field('date', dayOf(date))
      .field('walletId', walletId)
      .expect(201);
    const rows = await as(request(server()).get(`/transactions?statementId=${booked.body.id}`)).expect(200);
    return { txId: rows.body.data[0].id as string, statementId: booked.body.id as string };
  }

  /** A $20 monthly subscription paid by a $15 bank row on `day`. */
  async function paidSubscription(vendorName: string, day: Date, next: Date = day) {
    const created = await as(request(server()).post('/subscriptions'))
      .send({ vendorName, amount: PRICE, frequency: 'monthly', currency: 'USD', nextChargeDate: dayOf(next) })
      .expect(201);
    await as(request(server()).post(`/subscriptions/${created.body.id}/confirm`)).expect(201);
    const row = await bookExpense(`${vendorName} - Monthly plan`, PAID, day);
    await as(request(server()).post(`/subscriptions/${created.body.id}/charges`))
      .send({ transactionId: row.txId })
      .expect(201);
    return { id: created.body.id as string, ...row };
  }

  const paid = async (month: string) =>
    (await as(request(server()).get(`/subscriptions/month-status?month=${month}`)).expect(200)).body
      .paidAmount as number;
  const reportExpense = async (month: string) => {
    const [year, number] = month.split('-').map(Number);
    return (await as(request(server()).get(`/reports/monthly?year=${year}&month=${number}`)).expect(200))
      .body.comparison.currentPeriod.expense as number;
  };
  /** How Paid and the report's expense move when `act` runs. */
  async function moves(month: string, act: () => Promise<unknown>) {
    const [paidBefore, reportBefore] = [await paid(month), await reportExpense(month)];
    await act();
    const [paidAfter, reportAfter] = [await paid(month), await reportExpense(month)];
    return { paid: paidAfter - paidBefore, report: reportAfter - reportBefore };
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    owner = await registerAccount(app, email, 'Member One');
    // One currency, so no exchange rate is involved.
    await as(request(server()).patch(`/workspaces/${owner.workspaceId}`)).send({ currency: 'USD' }).expect(200);
    const category = await as(request(server()).post('/categories'))
      .send({ name: `Subscriptions ${stamp}`, type: 'expense' })
      .expect(201);
    categoryId = category.body.id;
    const wallet = await as(request(server()).post('/wallets'))
      .send({ name: 'Everyday account', currency: 'USD', initialBalance: 500 })
      .expect(201);
    walletId = wallet.body.id;
  });

  afterAll(async () => {
    if (dataSource) await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  const month = monthOf(pastDay);

  it('counts the bank row of a payment, at its amount', async () => {
    const { id } = await paidSubscription('Example Radio', pastDay);
    const status = (await as(request(server()).get(`/subscriptions/month-status?month=${month}`)).expect(200)).body;
    expect(status.items.find((item: { subscriptionId: string }) => item.subscriptionId === id)).toMatchObject({
      amount: PAID,
      paid: true,
      payments: [{ currency: 'USD', amount: PAID }],
    });
  });

  it('drops a payment whose row is a suspected duplicate, as the report does', async () => {
    const { txId } = await paidSubscription('ACME Radio Dup', pastDay);
    const moved = await moves(month, () =>
      dataSource.query('UPDATE transactions SET is_duplicate = true WHERE id = $1', [txId]),
    );
    expect(moved).toEqual({ paid: -PAID, report: -PAID });
  });

  it('drops a payment whose row is back in Review, as the report does', async () => {
    const { txId } = await paidSubscription('ACME Radio Review', pastDay);
    const moved = await moves(month, () =>
      dataSource.query('UPDATE transactions SET is_verified = false WHERE id = $1', [txId]),
    );
    expect(moved).toEqual({ paid: -PAID, report: -PAID });
  });

  it('drops a payment whose statement is in the trash, as the report does', async () => {
    const { statementId } = await paidSubscription('ACME Radio Trash', pastDay);
    const moved = await moves(month, () =>
      dataSource.query('UPDATE statements SET deleted_at = now() WHERE id = $1', [statementId]),
    );
    expect(moved).toEqual({ paid: -PAID, report: -PAID });
  });

  it('drops a payment whose row is left out of budgets, as Spent and the report do', async () => {
    const { txId } = await paidSubscription('ACME Radio Excluded', pastDay);
    const moved = await moves(month, () =>
      as(request(server()).put(`/transactions/${txId}`)).send({ excludedFromBudgets: true }).expect(200),
    );
    expect(moved).toEqual({ paid: -PAID, report: -PAID });
  });

  it('follows an edit of the row’s amount', async () => {
    const { txId } = await paidSubscription('ACME Radio Edit', pastDay);
    const moved = await moves(month, () =>
      as(request(server()).put(`/transactions/${txId}`)).send({ debit: EDITED }).expect(200),
    );
    expect(moved).toEqual({ paid: EDITED - PAID, report: EDITED - PAID });
  });

  it('follows an edit of the row’s amount in the month under way too', async () => {
    const { txId } = await paidSubscription('ACME Radio Today', today);
    const moved = await moves(monthOf(today), () =>
      as(request(server()).put(`/transactions/${txId}`)).send({ debit: EDITED }).expect(200),
    );
    expect(moved).toEqual({ paid: EDITED - PAID, report: EDITED - PAID });
  });

  it('in the month under way, a charge paid early whose row stops counting is still to come', async () => {
    const due = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 2);
    // Needs the charge two days on to be in this month.
    if (due.getMonth() !== today.getMonth()) return;
    const { id, txId } = await paidSubscription('ACME Radio Early', today, due);
    const current = monthOf(today);
    const moved = await moves(current, () =>
      dataSource.query('UPDATE transactions SET is_duplicate = true WHERE id = $1', [txId]),
    );
    expect(moved).toEqual({ paid: -PAID, report: -PAID });
    const status = (await as(request(server()).get('/subscriptions/month-status')).expect(200)).body;
    expect(status.items.find((item: { subscriptionId: string }) => item.subscriptionId === id)).toMatchObject({
      paid: false,
      amount: PRICE,
    });
  });
});
