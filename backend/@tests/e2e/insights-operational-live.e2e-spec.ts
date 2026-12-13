import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { Transaction } from '../../src/entities/transaction.entity';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

type Listed = { type: string; message: string; data: { count?: number } | null };

/**
 * The strip above every page reads the stored work insights, written by a refresh
 * that runs once a day. Its number follows the rows as they are now: confirming
 * a row in Review lowers it at once, and the last one takes the line away.
 */
describe('Operational insights follow the rows (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `insights-live-${Date.now()}@example.com`;
  let owner: E2eAccount;
  let categoryId: string;
  const rowIds: string[] = [];

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();

  async function unapproved(): Promise<Listed | undefined> {
    const res = await as(request(server()).get('/insights?locale=en')).expect(200);
    return res.body.items.find((item: Listed) => item.type === 'operational.unapproved_count');
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);

    owner = await registerAccount(app, email, 'Member One');
    const categories = await as(request(server()).get('/categories?type=expense')).expect(200);
    categoryId = categories.body[0].id;

    // Manual entries are born confirmed; these three wait as if imported.
    for (const [index, merchant] of ['ACME Store', 'Example Bakery', 'Sample Cafe'].entries()) {
      const statement = await as(request(server()).post('/statements/manual-expense'))
        .field('amount', '30')
        .field('currency', 'EUR')
        .field('merchant', merchant)
        .field('categoryId', categoryId)
        .field('date', `2026-06-0${index + 1}`)
        .expect(201);
      const listed = await as(
        request(server()).get(`/transactions?statementId=${statement.body.id}`),
      ).expect(200);
      rowIds.push(listed.body.data[0].id);
    }
    await dataSource.getRepository(Transaction).update(rowIds, { isVerified: false });
    await as(request(server()).post('/insights/refresh?locale=en')).expect(200);
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('counts what waits after the refresh', async () => {
    const insight = await unapproved();
    expect(insight?.data?.count).toBe(rowIds.length);
  });

  it('lowers the number, in the text as well, once a row is confirmed', async () => {
    await as(request(server()).post('/review-inbox/transactions/approve'))
      .send({ ids: [rowIds[0]] })
      .expect(200);

    const insight = await unapproved();
    const left = rowIds.length - 1;
    expect(insight?.data?.count).toBe(left);
    expect(insight?.message).toContain(String(left));
    expect(insight?.message).not.toContain(String(rowIds.length));
  });

  it('drops the line once nothing waits', async () => {
    await as(request(server()).post('/review-inbox/transactions/approve'))
      .send({ ids: rowIds.slice(1) })
      .expect(200);

    expect(await unapproved()).toBeUndefined();
  });
});
