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

/** `GET /statements/manual-expense/recent`: the caller's own latest hand-made entries, each distinct one once. */
describe('Recent manual entries (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = [`recent-a-${stamp}@example.com`, `recent-b-${stamp}@example.com`];
  let owner: E2eAccount;
  let member: E2eAccount;
  const server = () => app.getHttpServer();
  const as = (account: E2eAccount, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', account.workspaceId);

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, emails[0], 'Member One');
    member = await registerAccount(app, emails[1], 'Member Two');
  });

  afterAll(async () => {
    for (const email of [...emails].reverse()) await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  it('lists five distinct entries, newest first, without private rows or another member’s', async () => {
    const category = (
      await as(owner, request(server()).post('/categories'))
        .send({ name: 'Recent test', type: 'expense' })
        .expect(201)
    ).body.id as string;
    const add = async (merchant: string, amount: string) => {
      await as(owner, request(server()).post('/statements/manual-expense'))
        .field('amount', amount)
        .field('currency', 'EUR')
        .field('merchant', merchant)
        .field('categoryId', category)
        .field('date', '2026-12-10')
        .field('allowDuplicates', 'true')
        .expect(201);
      // createdAt orders the chips; keep the entries apart.
      await new Promise(resolve => setTimeout(resolve, 20));
    };
    await add('ACME Cleaning', '60.00');
    await add('ACME Private', '5.00');
    await add('ACME Other Member', '7.00');
    await add('ACME Market', '34.50');
    await add('ACME Cleaning', '60.00');
    await add('ACME Cafe', '8.20');
    await add('ACME Bakery', '4.20');
    await add('ACME Kiosk', '2.00');
    await add('ACME Garage', '90.00');

    await dataSource.query(
      'UPDATE transactions SET is_private = true WHERE workspace_id = $1 AND counterparty_name = $2',
      [owner.workspaceId, 'ACME Private'],
    );
    await dataSource.query(
      `UPDATE statements SET user_id = $1 WHERE workspace_id = $2 AND id IN (
         SELECT statement_id FROM transactions WHERE workspace_id = $2 AND counterparty_name = $3)`,
      [member.userId, owner.workspaceId, 'ACME Other Member'],
    );

    const recent = await as(owner, request(server()).get('/statements/manual-expense/recent')).expect(200);
    expect(recent.body.map((entry: { merchant: string }) => entry.merchant)).toEqual([
      'ACME Garage',
      'ACME Kiosk',
      'ACME Bakery',
      'ACME Cafe',
      'ACME Cleaning',
    ]);
    expect(recent.body[4]).toMatchObject({ amount: '60', currency: 'EUR', categoryId: category });
    // Another workspace sees none of it.
    const other = await as(member, request(server()).get('/statements/manual-expense/recent')).expect(200);
    expect(other.body).toEqual([]);
  });
});
