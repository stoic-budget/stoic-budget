import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { ExchangeRateProviders } from '../../../src/modules/exchange-rates/exchange-rate-providers';
import { type E2eAccount, registerAccount } from './e2e-app';

/**
 * A small multi-currency workspace whose figures sit on rounding boundaries:
 * converted amounts of 1.005 and 2.675, a month whose only flow is 1.125 out
 * (a net of −1.125), a Kuwaiti dinar balance ending in fils, yen booked to no
 * account, a currency with no rate in a month of its own, a rate that differs
 * between the two booking days and today, a refund, a two-legged transfer and a
 * row left out of budgets.
 */

/** Never reaches the internet: only the rates entered by hand exist. */
export function stubRateProviders(): void {
  for (const method of ['getRateFromApi', 'getRateFromPublicApi']) {
    vi.spyOn(ExchangeRateProviders.prototype as never, method as never).mockResolvedValue(
      null as never,
    );
  }
}

export const BASE = 'EUR';
/** A currency nobody has a rate for. */
export const UNRATED = 'ZZM';

const now = new Date();
const monthBack = (back: number) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1)).toISOString().slice(0, 7);
const endOf = (month: string) => {
  const [year, index] = month.split('-').map(Number);
  return new Date(Date.UTC(year, index, 0)).toISOString().slice(0, 10);
};
/** The measured month: every currency in it has a rate. */
export const LAST_MONTH = monthBack(1);
export const LAST_MONTH_END = endOf(LAST_MONTH);
/** Nothing but 1.125 spent. */
export const NEGATIVE_MONTH = monthBack(2);
export const NEGATIVE_MONTH_END = endOf(NEGATIVE_MONTH);
/** Nothing but money in the currency with no rate. */
export const UNRATED_MONTH = monthBack(3);
export const UNRATED_MONTH_END = endOf(UNRATED_MONTH);
/** Nothing but a refund into Food (2 EUR): the month's spending is negative. */
export const REFUND_MONTH = monthBack(5);
export const REFUND_MONTH_END = endOf(REFUND_MONTH);
/** Rows the screens may count differently: no amount, amount unlike debit, unconfirmed, pending, duplicate. */
export const ODD_MONTH = monthBack(4);
export const ODD_MONTH_END = endOf(ODD_MONTH);
export const TODAY = now.toISOString().slice(0, 10);
export const DAY_A = `${LAST_MONTH}-04`;
export const DAY_B = `${LAST_MONTH}-16`;
const DAY_NEGATIVE = `${NEGATIVE_MONTH}-04`;
const DAY_UNRATED = `${UNRATED_MONTH}-16`;

/** One unit of the currency in EUR, per day. */
export const RATES = {
  KWD: { [DAY_NEGATIVE]: 1, [DAY_A]: 1, [DAY_B]: 3, [TODAY]: 4 },
  JPY: { [DAY_A]: 0.00625, [DAY_B]: 0.005, [TODAY]: 0.004 },
} as const;

export interface MoneyFixture {
  owner: E2eAccount;
  categories: { food: string; travel: string; salary: string };
  wallets: { euro: string; savings: string; dinar: string };
  as: (req: request.Test) => request.Test;
  get: <T = any>(url: string) => Promise<T>;
}

export async function seedMoneyFixture(
  app: INestApplication,
  dataSource: DataSource,
  email: string,
): Promise<MoneyFixture> {
  const server = () => app.getHttpServer();
  const owner = await registerAccount(app, email, 'Member One');
  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const get = async <T = any>(url: string): Promise<T> =>
    (await as(request(server()).get(url)).expect(200)).body;
  const post = async (url: string, body: object) => {
    const res = await as(request(server()).post(url)).send(body);
    if (res.status !== 201) {
      throw new Error(`POST ${url} answered ${res.status}: ${JSON.stringify(res.body)}`);
    }
    return res.body;
  };

  await as(request(server()).patch(`/workspaces/${owner.workspaceId}`))
    .send({ currency: BASE })
    .expect(200);
  for (const [from, days] of Object.entries(RATES)) {
    for (const [date, rate] of Object.entries(days)) {
      await post('/exchange-rates/manual', { from, to: BASE, rate, date });
    }
  }

  const category = async (name: string, type: string) =>
    (await post('/categories', { name: `${name} ${email}`, type })).id as string;
  const categories = {
    food: await category('Food', 'expense'),
    travel: await category('Travel', 'expense'),
    salary: await category('Salary', 'income'),
  };
  const wallet = async (
    name: string,
    currency: string,
    initialBalance: number,
    type = 'checking',
  ) => (await post('/wallets', { name, currency, initialBalance, type })).id as string;
  const wallets = {
    euro: await wallet('Example Euro', BASE, 1000),
    // Savings are held but not for spending: the spendable figure leaves them out.
    savings: await wallet('Example Savings', BASE, 0, 'savings'),
    dinar: await wallet('Example Dinar', 'KWD', 100.123),
  };

  const spend = async (
    amount: string,
    currency: string,
    date: string,
    categoryId: string,
    walletId?: string,
  ): Promise<string> => {
    const req = as(request(server()).post('/statements/manual-expense'))
      .field('amount', amount)
      .field('currency', currency)
      .field('merchant', 'ACME Store')
      .field('categoryId', categoryId)
      .field('date', date);
    if (walletId) req.field('walletId', walletId);
    const answer = await req;
    if (answer.status !== 201) {
      throw new Error(`Spending ${amount} ${currency}: ${JSON.stringify(answer.body)}`);
    }
    const statement = answer.body;
    const listed = await get(`/transactions?statementId=${statement.id}`);
    return listed.data[0].id;
  };
  /** Money in, filed as a bank row would be: no route books income by hand. */
  const receive = (
    amount: string,
    currency: string,
    date: string,
    categoryId: string,
    walletId: string | null,
  ) =>
    dataSource.query(
      `INSERT INTO transactions
         (transaction_date, counterparty_name, payment_purpose, transaction_type, workspace_id,
          amount, credit, currency, category_id, wallet_id, is_verified)
       VALUES ($1, 'Example Employer', 'Income', 'income', $2, $3, $3, $4, $5, $6, true)`,
      [date, owner.workspaceId, amount, currency, categoryId, walletId],
    );

  // Food: 1.005 + 2.675 KWD at 1, 1.005 KWD at 3, 100 JPY at 0.00625, 10.10 EUR.
  await spend('1.005', 'KWD', DAY_A, categories.food, wallets.dinar);
  await spend('2.675', 'KWD', DAY_A, categories.food, wallets.dinar);
  await spend('1.005', 'KWD', DAY_B, categories.food, wallets.dinar);
  await spend('100', 'JPY', DAY_A, categories.food);
  await spend('10.10', BASE, DAY_B, categories.food, wallets.euro);
  await spend('1.125', 'KWD', DAY_A, categories.travel, wallets.dinar);
  await spend('1.125', 'KWD', DAY_NEGATIVE, categories.travel, wallets.dinar);
  await spend('500', UNRATED, DAY_UNRATED, categories.travel);
  // A refund into a spending category, and income.
  await receive('0.335', 'KWD', DAY_B, categories.food, wallets.dinar);
  await receive('2000', BASE, DAY_B, categories.salary, wallets.euro);
  // The refunds come from the same shop as the purchases, so a payee's page nets them too.
  await receive('2', BASE, `${REFUND_MONTH}-12`, categories.food, wallets.euro);
  await dataSource.query(
    `UPDATE transactions SET payee_id = (
        SELECT payee_id FROM transactions
         WHERE workspace_id = $1 AND counterparty_name = 'ACME Store' AND payee_id IS NOT NULL LIMIT 1)
      WHERE workspace_id = $1 AND transaction_type = 'income' AND category_id = $2`,
    [owner.workspaceId, categories.food],
  );
  // A move between own accounts, both legs: neither income nor spending.
  const out = await spend('200', BASE, DAY_B, categories.travel, wallets.euro);
  await receive('200', BASE, DAY_B, categories.salary, wallets.savings);
  await dataSource.query(
    `UPDATE transactions SET transfer_pair_id = pair.id
       FROM (SELECT gen_random_uuid() AS id) pair
      WHERE workspace_id = $1 AND (transactions.id = $2 OR wallet_id = $3)`,
    [owner.workspaceId, out, wallets.savings],
  );
  // Rows the filters and the amount columns can tell apart (EUR, rate 1, one food spend each).
  const odd = (debit: string, amount: string | null, flags: string) =>
    dataSource.query(
      `INSERT INTO transactions
         (transaction_date, counterparty_name, payment_purpose, transaction_type, workspace_id,
          amount, debit, currency, category_id, wallet_id, is_verified, is_pending, is_duplicate)
       VALUES ($1, 'ACME Store', 'Odd', 'expense', $2, $3, $4, 'EUR', $5, $6, ${flags})`,
      [`${ODD_MONTH}-10`, owner.workspaceId, amount, debit, categories.food, wallets.euro],
    );
  await odd('10', '10', 'true, false, false'); // the plain one
  await odd('20', null, 'true, false, false'); // no amount column
  await odd('25', '30', 'true, false, false'); // amount unlike debit
  await odd('5', '5', 'false, false, false'); // not confirmed
  await odd('7', '7', 'true, true, false'); // pending
  await odd('9', '9', 'true, false, true'); // a duplicate
  const excluded = await spend('77', BASE, DAY_B, categories.travel, wallets.euro);
  await dataSource.query('UPDATE transactions SET excluded_from_budgets = true WHERE id = $1', [
    excluded,
  ]);

  return { owner, categories, wallets, as, get, post };
}

/**
 * Every answer as text that two runs on the same day share: ids, instants and
 * the run's own e-mail masked, keys sorted, rows ordered by their masked text,
 * numbers cut to 12 significant digits.
 */
export function maskedSnapshot(screens: Record<string, unknown>, email: string): string {
  const mask = (text: string) =>
    text
      .replaceAll(email, '<email>')
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<id>')
      .replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g, '<instant>');
  const settle = (value: unknown): unknown => {
    if (Array.isArray(value)) {
      return value
        .map(settle)
        .sort((a, b) => mask(JSON.stringify(a)).localeCompare(mask(JSON.stringify(b))));
    }
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, item]) => [key, settle(item)]),
      );
    }
    // A float sum's last digit follows the order the rows came in.
    return typeof value === 'number' ? Number(value.toPrecision(12)) : value;
  };
  return `${mask(JSON.stringify(settle(screens), null, 2))}\n`;
}
