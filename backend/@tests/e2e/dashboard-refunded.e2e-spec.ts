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
 * Money in filed under a spending category takes spending off (a refund). When that leaves spending
 * below zero the dashboard says how much came back, so the tile can name it.
 */
describe('Dashboard: money in filed under spending (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `dashboard-refunded-${Date.now()}@example.com`;
  let owner: E2eAccount;
  let categoryId: string;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();
  const today = new Date().toISOString().slice(0, 10);
  const snapshot = async () =>
    (await as(request(server()).get('/dashboard?range=month')).expect(200)).body.snapshot;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, email, 'Refunded Owner');
    await as(request(server()).patch(`/workspaces/${owner.workspaceId}`))
      .send({ currency: 'USD' })
      .expect(200);
    const categories = await as(request(server()).get('/categories?type=expense')).expect(200);
    categoryId = (categories.body as Array<{ id: string; parentId: string | null }>).find(
      item => !item.parentId,
    )?.id as string;
    await as(request(server()).post('/statements/manual-expense'))
      .field('amount', '1508')
      .field('currency', 'USD')
      .field('merchant', 'ACME Store - Rent and groceries')
      .field('categoryId', categoryId)
      .field('date', today)
      .expect(201);
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('names the money that came back, and counts none of it as income', async () => {
    expect(await snapshot()).toMatchObject({ expense30d: 1508, refunded30d: 0, income30d: 0 });

    // A salary filed under a spending category, as a newcomer does with "Select all".
    await dataSource.query(
      `INSERT INTO transactions
         (transaction_date, counterparty_name, payment_purpose, transaction_type, workspace_id,
          amount, credit, currency, is_verified, category_id)
       VALUES ($1, 'ACME Employer', 'Salary', 'income', $2, 2200, 2200, 'USD', true, $3)`,
      [today, owner.workspaceId, categoryId],
    );

    // Net is right (2,200 - 1,508); the tile can say the 2,200 is what lowered spending.
    expect(await snapshot()).toMatchObject({
      expense30d: -692,
      refunded30d: 2200,
      income30d: 0,
      netFlow30d: 692,
    });
  });
});
