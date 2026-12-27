import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { maxAmountFor } from '../../src/contracts/money/minor';
import { accessTokenOf, deleteUserByEmail, e2eTestingModule } from './helpers/e2e-app';

/**
 * An amount past what the money code counts exactly in its currency is a 400 naming the field
 * (#1725), never the 500 `toMinor` throws once it is too large. Each currency has its own limit:
 * 9 trillion in hundredths (EUR, IRR), 250 billion for four-decimal CLF.
 */
describe('A too-large amount (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let accessToken: string;
  let workspaceId: string;
  let categoryId: string;

  const testUser = {
    email: `huge-amount-e2e-${Date.now()}@example.com`,
    password: 'Test123!@#',
    name: 'Member One',
  };
  const TOO_LARGE_ISSUE = 'amount: The amount is too large';

  const manualExpense = (amount: string, currency = 'EUR') =>
    request(app.getHttpServer())
      .post('/statements/manual-expense')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('x-workspace-id', workspaceId)
      .field('amount', amount)
      .field('currency', currency)
      .field('merchant', 'Huge Example Shop')
      .field('date', '2026-02-20')
      .field('categoryId', categoryId);

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);

    await request(app.getHttpServer()).post('/auth/register').send(testUser);
    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: testUser.email, password: testUser.password });
    accessToken = accessTokenOf(login);
    workspaceId = login.body.user.workspaceId;

    const categories = await request(app.getHttpServer())
      .get('/categories?type=expense')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('x-workspace-id', workspaceId)
      .expect(200);
    categoryId = categories.body[0].id;
  });

  afterAll(async () => {
    if (dataSource && workspaceId) {
      await dataSource.query('DELETE FROM payables WHERE workspace_id = $1', [workspaceId]);
      await dataSource.query('DELETE FROM transactions WHERE workspace_id = $1', [workspaceId]);
      await dataSource.query('DELETE FROM statements WHERE workspace_id = $1', [workspaceId]);
      await deleteUserByEmail(dataSource, testUser.email);
    }
    await app.close();
  });

  it('refuses a manual expense past the limit with a field error', async () => {
    const response = await manualExpense('99999999999999999').expect(400);

    expect(response.body.error.code).toBe('REQUEST_INVALID');
    expect(response.body.error.details.issues).toContain(TOO_LARGE_ISSUE);
  });

  it('refuses a EUR amount over the EUR limit', async () => {
    const response = await manualExpense(String(maxAmountFor('EUR') + 1)).expect(400);

    expect(response.body.error.details.issues).toContain(TOO_LARGE_ISSUE);
  });

  it('creates an IRR amount past 250 billion, which IRR counts exactly', async () => {
    const response = await manualExpense('500000000000.50', 'IRR').expect(201);

    expect(Number(response.body.totalDebit)).toBe(500_000_000_000.5);
  });

  it('creates a CLF amount at the CLF limit and refuses one over it', async () => {
    const limit = maxAmountFor('CLF');
    const created = await manualExpense(String(limit), 'CLF').expect(201);
    expect(Number(created.body.totalDebit)).toBe(limit);

    const refused = await manualExpense(String(limit + 1), 'CLF').expect(400);
    expect(refused.body.error.code).toBe('REQUEST_INVALID');
    expect(refused.body.error.details.issues).toContain(TOO_LARGE_ISSUE);
  });

  const clfRow = async () => {
    const created = await manualExpense('12.5', 'CLF').expect(201);
    const [row] = await dataSource.query('SELECT id FROM transactions WHERE statement_id = $1', [
      created.body.id,
    ]);
    return { statementId: created.body.id as string, rowId: row.id as string };
  };
  const post = (path: string, body: object) =>
    request(app.getHttpServer())
      .post(path)
      .set('Authorization', `Bearer ${accessToken}`)
      .set('x-workspace-id', workspaceId)
      .send(body);

  it('refuses a split part, a statement row and a bill past the CLF limit', async () => {
    const over = maxAmountFor('CLF') + 1;
    const { statementId, rowId } = await clfRow();

    const split = await post(`/transactions/${rowId}/split`, {
      parts: [{ amount: over }, { amount: 1 }],
    }).expect(400);
    expect(split.body.error.details.issues).toContain('parts.amount: The amount is too large');

    const row = await post(`/statements/${statementId}/rows`, {
      transactionDate: '2026-02-21',
      counterpartyName: 'Huge Example Shop',
      amount: -over,
    }).expect(400);
    expect(row.body.error.details.issues).toContain(TOO_LARGE_ISSUE);

    const bill = await post('/payables', {
      vendor: 'Huge Example Supplier',
      amount: over,
      currency: 'CLF',
    }).expect(400);
    expect(bill.body.error.details.issues).toContain(TOO_LARGE_ISSUE);
    await post('/payables', {
      vendor: 'Huge Example Supplier',
      amount: maxAmountFor('CLF'),
      currency: 'CLF',
    }).expect(201);
  });

  it('refuses an edit of a CLF row past the CLF limit', async () => {
    const created = await manualExpense('13.5', 'CLF').expect(201);
    const [row] = await dataSource.query('SELECT id FROM transactions WHERE statement_id = $1', [
      created.body.id,
    ]);

    const response = await request(app.getHttpServer())
      .put(`/transactions/${row.id}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .set('x-workspace-id', workspaceId)
      .send({ amount: maxAmountFor('CLF') + 1 })
      .expect(400);

    expect(response.body.error.details.issues).toContain(TOO_LARGE_ISSUE);
    const [stored] = await dataSource.query('SELECT amount FROM transactions WHERE id = $1', [
      row.id,
    ]);
    expect(Number(stored.amount)).toBe(13.5);
  });

  it('refuses a transaction edit past the limit with a field error', async () => {
    const created = await manualExpense('12.50').expect(201);
    const [row] = await dataSource.query('SELECT id FROM transactions WHERE statement_id = $1', [
      created.body.id,
    ]);

    const response = await request(app.getHttpServer())
      .put(`/transactions/${row.id}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .set('x-workspace-id', workspaceId)
      .send({ amount: 1e15 })
      .expect(400);

    expect(response.body.error.code).toBe('REQUEST_INVALID');
    expect(response.body.error.details.issues).toContain(TOO_LARGE_ISSUE);
  });
});
