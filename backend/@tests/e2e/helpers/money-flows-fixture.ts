import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { registerAccount } from './e2e-app';
import { LAST_MONTH, TODAY } from './money-fixture';

/**
 * A workspace in one currency for the figures outside the reports: the rows only a shared
 * definition reads alike. In each of the three months before this one a salary with no debit or
 * credit side; last month also a purchase with no side (90), a plain one (60), a refund into the
 * same category (30) and a subscription charge with no side (12). So last month spent
 * 90 + 60 − 30 + 12 = 132 and earned 3000, and the window earned 9000.
 */
export const SALARY = 3000;
export const SPENT = 132;

const monthBack = (back: number) => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1))
    .toISOString()
    .slice(0, 7);
};

export async function seedFlowsFixture(
  app: INestApplication,
  dataSource: DataSource,
  email: string,
) {
  const server = () => app.getHttpServer();
  const owner = await registerAccount(app, email, 'Member Two');
  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const get = async <T = any>(url: string): Promise<T> =>
    (await as(request(server()).get(url)).expect(200)).body;
  const post = async (url: string, body: object, status = 201) =>
    (await as(request(server()).post(url)).send(body).expect(status)).body;

  await as(request(server()).patch(`/workspaces/${owner.workspaceId}`))
    .send({ currency: 'EUR' })
    .expect(200);
  const category = async (name: string, type: string) =>
    (await post('/categories', { name: `${name} ${email}`, type })).id as string;
  const categories = {
    food: await category('Food', 'expense'),
    fun: await category('Fun', 'expense'),
    salary: await category('Salary', 'income'),
  };
  const wallet = (await post('/wallets', { name: 'Example Euro', currency: 'EUR', type: 'checking' }))
    .id as string;

  const row = async (fields: {
    date: string;
    party: string;
    type: 'income' | 'expense';
    category: string;
    amount: number;
    debit?: number;
    credit?: number;
    pending?: boolean;
  }): Promise<string> => {
    const [created] = await dataSource.query(
      `INSERT INTO transactions
         (transaction_date, counterparty_name, payment_purpose, transaction_type, workspace_id,
          amount, debit, credit, currency, category_id, wallet_id, is_verified, is_pending)
       VALUES ($1, $2, 'Flow', $3, $4, $5, $6, $7, 'EUR', $8, $9, true, $10)
       RETURNING id`,
      [
        fields.date,
        fields.party,
        fields.type,
        owner.workspaceId,
        fields.amount,
        fields.debit ?? null,
        fields.credit ?? null,
        fields.category,
        wallet,
        fields.pending ?? false,
      ],
    );
    return created.id;
  };

  for (const back of [3, 2, 1]) {
    await row({
      date: `${monthBack(back)}-02`,
      party: 'Example Employer',
      type: 'income',
      category: categories.salary,
      amount: SALARY,
    });
  }
  const shop = { date: `${LAST_MONTH}-05`, party: 'ACME Store', category: categories.food };
  await row({ ...shop, type: 'expense', amount: 90 });
  // Its amount says 65: what moved is the debit.
  await row({ ...shop, type: 'expense', amount: 65, debit: 60 });
  await row({ ...shop, type: 'income', amount: 30, credit: 30 });
  const charge = await row({
    date: `${LAST_MONTH}-06`,
    party: 'Example Streaming',
    type: 'expense',
    category: categories.fun,
    amount: 12,
  });
  const subscription = await post('/subscriptions', {
    vendorName: 'Example Streaming',
    amount: 12,
    frequency: 'monthly',
    currency: 'EUR',
    nextChargeDate: new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10),
  });
  await post(`/subscriptions/${subscription.id}/confirm`, {});
  await dataSource.query('DELETE FROM subscription_charges WHERE workspace_id = $1', [
    owner.workspaceId,
  ]);
  await dataSource.query(
    `INSERT INTO subscription_charges (workspace_id, subscription_id, transaction_id, charge_date,
                                       expected_amount, amount, currency, match_status)
     VALUES ($1, $2, $3, $4, 12, 12, 'EUR', 'matched')`,
    [owner.workspaceId, subscription.id, charge, `${LAST_MONTH}-06`],
  );
  // A card hold: its booked side (10) and its amount (15) differ.
  await row({
    date: TODAY,
    party: 'Example Fuel',
    type: 'expense',
    category: categories.fun,
    amount: 15,
    debit: 10,
    pending: true,
  });

  return { owner, categories, get, post };
}
