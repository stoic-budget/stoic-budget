import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { MAX_AMOUNT } from '../../src/contracts/money/minor';
import { accessTokenOf, deleteUserByEmail, e2eTestingModule } from './helpers/e2e-app';

/**
 * An amount past what the money code counts exactly is a 400 naming the field (#1725), never the 500
 * `toMinor` throws once it is too large.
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

  it('creates a manual expense at the limit, even in a four-decimal currency', async () => {
    const response = await manualExpense(String(MAX_AMOUNT), 'CLF').expect(201);

    expect(Number(response.body.totalDebit)).toBe(MAX_AMOUNT);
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
