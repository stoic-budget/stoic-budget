import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { CategorizationRule } from '../../src/entities/categorization-rule.entity';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/** Merging a category into another moves everything that pointed at it, in one go, and only in its own workspace. */
describe('Merging categories (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = [`merge-cat-a-${stamp}@example.com`, `merge-cat-b-${stamp}@example.com`];
  let owner: E2eAccount;
  let stranger: E2eAccount;
  const server = () => app.getHttpServer();
  const as = (account: E2eAccount, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', account.workspaceId);
  const category = async (account: E2eAccount, name: string) =>
    (
      await as(account, request(server()).post('/categories'))
        .send({ name, type: 'expense' })
        .expect(201)
    ).body.id as string;
  const budget = (account: E2eAccount, categoryId: string, limitAmount: number) =>
    as(account, request(server()).post('/budgets'))
      .send({ name: 'Monthly', categoryId, limitAmount, periodType: 'monthly', currency: 'EUR' })
      .expect(201);

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, emails[0], 'Member One');
    stranger = await registerAccount(app, emails[1], 'Member Two');
  });

  afterAll(async () => {
    for (const email of emails) await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  it('moves rows, rules and budgets, asks about two budgets, and deletes the merged category', async () => {
    const from = await category(owner, 'Eating out');
    const into = await category(owner, 'Restaurants');
    await as(owner, request(server()).post('/statements/manual-expense'))
      .field('amount', '12.50')
      .field('currency', 'EUR')
      .field('merchant', 'ACME Diner')
      .field('categoryId', from)
      .field('date', '2026-12-10')
      .expect(201);
    const rules = dataSource.getRepository(CategorizationRule);
    const rule = await rules.save(
      rules.create({
        userId: owner.userId,
        workspaceId: owner.workspaceId,
        name: 'Diner is eating out',
        conditions: [{ field: 'counterparty_name', operator: 'contains', value: 'ACME Diner' }] as never,
        result: { categoryId: from },
        isActive: true,
        priority: 0,
      }),
    );
    await budget(owner, from, 100);
    await budget(owner, into, 300);
    // A tax rule of the same direction on both: the survivor's stays, the other goes with the category.
    for (const categoryId of [from, into]) {
      await dataSource.query(
        "INSERT INTO tax_rules (workspace_id, category_id, tax_rate_code, direction) VALUES ($1, $2, 'VAT_STD', 'expense')",
        [owner.workspaceId, categoryId],
      );
    }
    // Its DATEV account follows the category.
    await dataSource.query(
      "INSERT INTO workspace_service_settings (workspace_id, key, config) VALUES ($1, 'datev', $2::jsonb)",
      [owner.workspaceId, JSON.stringify({ chart: 'skr03', accounts: { [from]: '4400' } })],
    );

    const preview = await as(
      owner,
      request(server()).get(`/categories/${from}/merge-preview?intoId=${into}`),
    ).expect(200);
    expect(preview.body).toMatchObject({ transactions: 1, rules: 1, budgets: 1 });
    expect(preview.body.conflicts).toEqual([
      expect.objectContaining({ keptLimit: 300, removedLimit: 100, canAdd: true }),
    ]);

    // Two budgets for one period: the person has to say which limit stays.
    await as(owner, request(server()).post(`/categories/${from}/merge`)).send({ intoId: into }).expect(400);

    await as(owner, request(server()).post(`/categories/${from}/merge`))
      .send({ intoId: into, budgets: 'add' })
      .expect(201);

    const [rows] = await dataSource.query(
      'SELECT count(*)::int n FROM transactions WHERE workspace_id = $1 AND category_id = $2',
      [owner.workspaceId, into],
    );
    expect(rows.n).toBe(1);
    expect((await rules.findOneByOrFail({ id: rule.id })).result.categoryId).toBe(into);
    const budgets = await dataSource.query(
      'SELECT limit_amount FROM budgets WHERE workspace_id = $1 AND category_id = $2',
      [owner.workspaceId, into],
    );
    expect(budgets.map((row: { limit_amount: string }) => Number(row.limit_amount))).toEqual([400]);
    const [taxRules] = await dataSource.query(
      'SELECT count(*)::int n FROM tax_rules WHERE workspace_id = $1 AND category_id = $2',
      [owner.workspaceId, into],
    );
    expect(taxRules.n).toBe(1);
    const [datev] = await dataSource.query(
      "SELECT config FROM workspace_service_settings WHERE workspace_id = $1 AND key = 'datev'",
      [owner.workspaceId],
    );
    expect(datev.config.accounts).toEqual({ [into]: '4400' });
    await as(owner, request(server()).get(`/categories/${from}`)).expect(404);
  });

  it('moves a receipt waiting for approval, and its lines, to the survivor (#2083)', async () => {
    const from = await category(owner, 'Coffee');
    const into = await category(owner, 'Cafes');
    const parsed = {
      amount: 4.2,
      currency: 'EUR',
      date: '2026-12-11',
      vendor: 'ACME Coffee',
      categoryId: from,
      lineItems: [
        { description: 'Flat white', amount: 3.2, categoryId: from },
        { description: 'Cookie', amount: 1, categoryId: null },
      ],
    };
    const [{ id: receiptId }] = await dataSource.query(
      `INSERT INTO receipts (user_id, workspace_id, source, subject, sender, received_at, parsed_data, status)
       VALUES ($1, $2, 'imap', 'ACME Coffee', 'shop@example.com', now(), $3::jsonb, 'draft') RETURNING id`,
      [owner.userId, owner.workspaceId, JSON.stringify(parsed)],
    );

    await as(owner, request(server()).post(`/categories/${from}/merge`))
      .send({ intoId: into })
      .expect(201);

    const [receipt] = await dataSource.query('SELECT parsed_data FROM receipts WHERE id = $1', [
      receiptId,
    ]);
    expect(receipt.parsed_data.categoryId).toBe(into);
    expect(receipt.parsed_data.lineItems.map((line: { categoryId: string | null }) => line.categoryId)).toEqual([
      into,
      null,
    ]);
    const approved = await as(owner, request(server()).post(`/receipts/${receiptId}/approve`))
      .send({})
      .expect(201);
    const [booked] = await dataSource.query('SELECT category_id FROM transactions WHERE id = $1', [
      approved.body.transaction.id,
    ]);
    expect(booked.category_id).toBe(into);
  });

  it('refuses a category of another workspace, itself and a different type', async () => {
    const mine = await category(owner, 'Pets');
    const theirs = await category(stranger, 'Pets');
    const income = (
      await as(owner, request(server()).post('/categories')).send({ name: 'Gifts', type: 'income' })
    ).body.id as string;
    await as(owner, request(server()).post(`/categories/${mine}/merge`)).send({ intoId: theirs }).expect(404);
    await as(owner, request(server()).post(`/categories/${mine}/merge`)).send({ intoId: mine }).expect(400);
    await as(owner, request(server()).post(`/categories/${mine}/merge`)).send({ intoId: income }).expect(400);
    await as(owner, request(server()).get(`/categories/${mine}`)).expect(200);
  });
});
