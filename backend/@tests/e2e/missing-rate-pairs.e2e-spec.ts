vi.mock('franc', () => ({
  franc: () => 'und',
}));

import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { deleteUserByEmail, e2eTestingModule, registerAccount } from './helpers/e2e-app';
import { stubRateProviders } from './helpers/money-fixture';

/**
 * "Set a rate" for a figure that needs another pair than currency to workspace currency: the rates
 * page offers exactly the pair and day, and saving what it offers makes the figure appear.
 */
describe('The pair a missing rate is asked for (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const emails: string[] = [];

  /** A workspace of its own in `currency`, with what it takes to talk to it. */
  async function workspace(currency: string, germany = false) {
    const email = `rate-pairs-${emails.length}-${Date.now()}@example.com`;
    emails.push(email);
    const owner = await registerAccount(app, email, 'Member One');
    const call = (method: 'get' | 'post' | 'put' | 'patch', url: string) =>
      request(app.getHttpServer())
        [method](url)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId);
    const get = async (url: string) => (await call('get', url).expect(200)).body;
    const post = async (url: string, body: object) =>
      (await call('post', url).send(body).expect(201)).body;
    await call('patch', `/workspaces/${owner.workspaceId}`).send({ currency }).expect(200);
    if (germany) {
      await call('put', '/tax/settings/jurisdiction')
        .send({ code: 'DE', effectiveFrom: '2025-01-01' })
        .expect(200);
    }
    const category = async (type: 'expense' | 'income') =>
      (await post('/categories', { name: `${type} ${email}`, type })).id as string;
    const spend = async (amount: string, code: string, date: string, categoryId: string) => {
      const created = await call('post', '/statements/manual-expense')
        .field('amount', amount)
        .field('currency', code)
        .field('merchant', 'ACME Store')
        .field('categoryId', categoryId)
        .field('date', date)
        .expect(201);
      const [row] = await dataSource.query('SELECT id FROM transactions WHERE statement_id = $1', [
        created.body.id,
      ]);
      return row.id as string;
    };
    const income = async (amount: string, code: string, date: string) => {
      const [row] = await dataSource.query(
        `INSERT INTO transactions
           (transaction_date, counterparty_name, payment_purpose, transaction_type, workspace_id,
            amount, credit, currency, category_id, is_verified)
         VALUES ($1, 'ACME Client', 'Income', 'income', $2, $3, $3, $4, $5, true) RETURNING id`,
        [date, owner.workspaceId, amount, code, await category('income')],
      );
      return row.id as string;
    };
    /** Saves the rate the rates page offers for `from` into `to`; fails when it offers none. */
    const setOffered = async (from: string, to: string, rate: number) => {
      const coverage = await get('/exchange-rates/coverage');
      const offer = coverage.currencies.find(
        (item: { currency: string; to?: string; firstMissingDay: string | null }) =>
          item.currency === from &&
          (item.to ?? coverage.currency) === to &&
          item.firstMissingDay !== null,
      );
      expect(offer, `no ${from} into ${to} in ${JSON.stringify(coverage)}`).toBeDefined();
      await post('/exchange-rates/manual', {
        from: offer.currency,
        to: offer.to ?? coverage.currency,
        rate,
        date: offer.firstMissingDay,
      });
    };
    /** A sent invoice over `amount` in `code`, its receivable paid by the bank row. */
    const paidInvoice = async (amount: number, code: string, rowId: string, day: string) => {
      await call('put', '/business-profile')
        .send({ legalName: 'ACME Studio', addressLines: '1 Example Street' })
        .expect(200);
      const client = await post('/clients', {
        name: 'ACME Client',
        email: 'billing@example.com',
        currency: code,
      });
      const taxRate = await post('/tax-rates', { name: 'Example 10%', rate: 10 });
      const invoice = await post('/invoices', {
        clientId: client.id,
        issueDate: day,
        dueDate: day,
        currency: code,
        pricesIncludeTax: true,
        lineItems: [{ description: 'Design work', quantity: 1, unitPrice: amount, taxRateId: taxRate.id }],
      });
      await call('put', `/invoices/${invoice.id}/send`).expect(200);
      const [{ payable_id: payableId }] = await dataSource.query(
        'SELECT payable_id FROM invoices WHERE id = $1',
        [invoice.id],
      );
      await post(`/payables/${payableId}/payments`, {
        amount,
        paidOn: day,
        linkedTransactionId: rowId,
      });
    };
    return { owner, call, get, post, category, spend, income, setOffered, paidInvoice };
  }

  /** Rows paying an invoice are worked out after the commit. */
  const waiting = (rowId: string) =>
    vi.waitFor(async () => {
      const [row] = await dataSource.query('SELECT tax_source FROM transactions WHERE id = $1', [
        rowId,
      ]);
      expect(row.tax_source).toBe('parsed');
    });

  beforeAll(async () => {
    stubRateProviders();
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
  });

  afterAll(async () => {
    for (const email of emails) await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  it('a workspace-currency row in a German non-euro workspace: UStVA and DATEV need it in euros', async () => {
    const ws = await workspace('ISK', true);
    await ws.spend('119', 'ISK', '2026-03-10', await ws.category('expense'));
    const period = 'periodStart=2026-03-01&periodEnd=2026-03-31';
    const preview = 'from=2026-03-01&to=2026-03-31';

    let ustva = await ws.get(`/tax/returns/ustva?${period}`);
    expect(ustva.missingRates).toEqual([expect.objectContaining({ currency: 'ISK', to: 'EUR' })]);
    const datev = await ws.get(`/tax/datev/preview?${preview}`);
    expect(datev.skipped.missing).toEqual([{ currency: 'ISK', to: 'EUR', firstDay: '2026-03-10' }]);

    await ws.setOffered('ISK', 'EUR', 0.5);

    ustva = await ws.get(`/tax/returns/ustva?${period}`);
    expect(ustva.missingRates).toEqual([]);
    expect(ustva.form.fields).toContainEqual(expect.objectContaining({ kz: '66', amount: 9.5 }));
    expect((await ws.get(`/tax/datev/preview?${preview}`)).skipped.missing).toEqual([]);
  });

  it('a paid foreign invoice no row carries the currency of', async () => {
    const ws = await workspace('EUR', true);
    const row = await ws.income('500', 'EUR', '2026-04-06');
    await ws.paidInvoice(1100, 'NZD', row, '2026-04-06');
    await waiting(row);
    const url = '/tax/returns/preview?periodStart=2026-04-01&periodEnd=2026-04-30';
    expect((await ws.get(url)).missingRates).toEqual([
      expect.objectContaining({ currency: 'NZD', date: '2026-04-06' }),
    ]);

    await ws.setOffered('NZD', 'EUR', 0.5);

    const rated = await ws.get(url);
    expect(rated.missingRates).toEqual([]);
    expect(rated.outputTax).toBeGreaterThan(0);
  });

  it('a foreign invoice paid into an account in a third currency: each pair it lacks', async () => {
    const ws = await workspace('EUR', true);
    const row = await ws.income('2000', 'ZAR', '2026-05-06');
    await ws.paidInvoice(1100, 'NOK', row, '2026-05-06');
    await waiting(row);
    const url = '/tax/returns/preview?periodStart=2026-05-01&periodEnd=2026-05-31';
    expect((await ws.get(url)).missingRates).toEqual([
      expect.objectContaining({ currency: 'NOK', to: 'ZAR' }),
      expect.objectContaining({ currency: 'ZAR' }),
    ]);

    await ws.setOffered('NOK', 'ZAR', 1.7);
    await ws.setOffered('ZAR', 'EUR', 0.05);

    const rated = await ws.get(url);
    expect(rated.missingRates).toEqual([]);
    expect(rated.outputTax).toBeGreaterThan(0);
  });

  it('a budget kept in another currency than the workspace, with rows in a third', async () => {
    const ws = await workspace('EUR');
    const categoryId = await ws.category('expense');
    const budget = await ws.post('/budgets', {
      name: 'Example Budget',
      categoryId,
      limitAmount: 1000,
      periodType: 'annual',
      currency: 'MXN',
    });
    const today = (await ws.get('/exchange-rates/coverage')).today;
    await ws.spend('400', 'THB', today, categoryId);
    const read = async () =>
      (await ws.get('/budgets')).find((item: { id: string }) => item.id === budget.id);
    expect(await read()).toMatchObject({
      spentAmount: null,
      missing: [{ currency: 'THB', to: 'MXN', firstDay: today }],
    });

    await ws.setOffered('THB', 'MXN', 0.5);

    expect(await read()).toMatchObject({ spentAmount: 200, missing: [] });
  });

  it('a goal kept in another currency than the workspace, with a line in a third', async () => {
    const ws = await workspace('EUR');
    const goal = await ws.post('/goals', { name: 'Example Goal', targetAmount: 5000, currency: 'CLP' });
    await ws.post(`/goals/${goal.id}/items`, {
      name: 'Example Item',
      estimatedAmount: 100,
      currency: 'PHP',
    });
    const url = `/goals/${goal.id}/items`;
    const before = await ws.get(url);
    expect(before.summary.missing).toEqual([
      expect.objectContaining({ currency: 'PHP', to: 'CLP' }),
    ]);
    expect(before.summary.estimatedTotal).toBeNull();

    await ws.setOffered('PHP', 'CLP', 15);

    const after = await ws.get(url);
    expect(after.summary.missing).toEqual([]);
    expect(after.summary.estimatedTotal).toBe(1500);
  });

  it('a ledger kept in another currency than the workspace: its pair is offered', async () => {
    const ws = await workspace('ISK');
    await dataSource.query('UPDATE workspaces SET ledger_base_currency = $1 WHERE id = $2', [
      'NZD',
      ws.owner.workspaceId,
    ]);
    await ws.spend('100', 'NOK', '2026-03-02', await ws.category('expense'));

    await ws.setOffered('NOK', 'NZD', 0.2);
  });

  it('a statement in two currencies states no total and no movement, never a sum of both', async () => {
    const ws = await workspace('ISK');
    const rowId = await ws.spend('100', 'NOK', '2026-03-02', await ws.category('expense'));
    const wallet = await ws.post('/wallets', { name: 'Example account', currency: 'NOK' });
    const [{ statement_id: id }] = await dataSource.query(
      'SELECT statement_id FROM transactions WHERE id = $1',
      [rowId],
    );
    await dataSource.query(
      `INSERT INTO transactions
         (transaction_date, counterparty_name, payment_purpose, transaction_type, workspace_id,
          amount, debit, currency, statement_id, is_verified)
       VALUES ('2026-03-03', 'ACME Store', 'Purchase', 'expense', $1, 5, 5, 'NZD', $2, true)`,
      [ws.owner.workspaceId, id],
    );
    await dataSource.query(
      `UPDATE statements SET file_name = 'example.csv', file_type = 'csv', wallet_id = $1,
         statement_date_from = '2026-03-01', statement_date_to = '2026-03-31' WHERE id = $2`,
      [wallet.id, id],
    );

    const list = await ws.get('/statements');
    const coverage = await ws.get(`/wallets/${wallet.id}/statement-coverage`);

    expect(list.data[0]).toMatchObject({ totalDebit: null, totalCredit: null });
    expect(coverage.periods).toMatchObject([{ statementId: id, counted: null, pending: null }]);
  });

  // The whole chain: the request, the event, the listener that fills the row.
  it('a manual rate posted over HTTP fills the waiting invoice row', async () => {
    const ws = await workspace('ISK');
    const rowId = await ws.income('1200', 'ISK', '2026-03-02');
    await ws.paidInvoice(100, 'NOK', rowId, '2026-03-02');
    await waiting(rowId);
    const taxOf = async () =>
      (await dataSource.query('SELECT tax_amount FROM transactions WHERE id = $1', [rowId]))[0]
        .tax_amount;
    expect(await taxOf()).toBeNull();

    await ws.setOffered('NOK', 'ISK', 12);

    await vi.waitFor(async () => expect(await taxOf()).not.toBeNull(), { timeout: 10_000 });
  });
});
