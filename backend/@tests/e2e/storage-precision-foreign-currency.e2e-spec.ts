vi.mock('franc', () => ({
  franc: () => 'und',
}));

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

/** The currency of a foreign amount is recorded when named and unknown (null) otherwise (plan D4). */
describe('Foreign amount currency (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `storage-foreign-${Date.now()}@example.com`;
  let owner: E2eAccount;
  let rowId: string;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();
  const stored = async () => {
    const [row] = await dataSource.query(
      `SELECT "amount_foreign"::text AS foreign_amount, "amount_foreign_currency" AS foreign_currency, "currency"
         FROM "transactions" WHERE "id" = $1`,
      [rowId],
    );
    return row;
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, email, 'Storage Foreign Owner');
    const categories = await as(request(server()).get('/categories?type=expense')).expect(200);
    await as(request(server()).post('/statements/manual-expense'))
      .field('amount', '100')
      .field('currency', 'USD')
      .field('merchant', 'ACME Store')
      .field('categoryId', categories.body[0].id)
      .field('date', '2026-03-01')
      .expect(201);
    const [row] = await dataSource.query(`SELECT "id" FROM "transactions" WHERE "workspace_id" = $1`, [
      owner.workspaceId,
    ]);
    rowId = row.id;
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('is unknown for a row that never had one, and the answer says null', async () => {
    expect(await stored()).toMatchObject({ foreign_currency: null });
    const list = await as(request(server()).get('/transactions')).expect(200);
    const rows = list.body.data ?? list.body.items ?? list.body;
    expect(rows.find((item: { id: string }) => item.id === rowId).amountForeignCurrency).toBeNull();
  });

  it('records the currency an edit names, keeps it through an amount edit, clears it with the amount', async () => {
    await as(request(server()).put(`/transactions/${rowId}`))
      .send({ amountForeign: 90, amountForeignCurrency: 'EUR' })
      .expect(200);
    expect(await stored()).toMatchObject({ foreign_amount: '90.0000', foreign_currency: 'EUR', currency: 'USD' });

    await as(request(server()).put(`/transactions/${rowId}`)).send({ amountForeign: 95 }).expect(200);
    expect(await stored()).toMatchObject({ foreign_amount: '95.0000', foreign_currency: 'EUR' });

    await as(request(server()).put(`/transactions/${rowId}`)).send({ amountForeign: null }).expect(200);
    expect(await stored()).toMatchObject({ foreign_amount: null, foreign_currency: null });
  });
});
