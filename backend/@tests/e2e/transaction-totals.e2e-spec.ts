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

/** `GET /transactions/totals`: the rows of a filter or a selection, summed per currency, counted like every spending figure. */
describe('Transaction totals (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = [`totals-a-${stamp}@example.com`, `totals-b-${stamp}@example.com`];
  let owner: E2eAccount;
  let stranger: E2eAccount;
  const server = () => app.getHttpServer();
  const as = (account: E2eAccount, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', account.workspaceId);
  const categoryOf = async (account: E2eAccount, name: string) =>
    (
      await as(account, request(server()).post('/categories'))
        .send({ name, type: 'expense' })
        .expect(201)
    ).body.id as string;
  const spend = async (account: E2eAccount, categoryId: string, merchant: string, amount: string) =>
    as(account, request(server()).post('/statements/manual-expense'))
      .field('amount', amount)
      .field('currency', 'EUR')
      .field('merchant', merchant)
      .field('categoryId', categoryId)
      .field('date', '2026-12-10')
      .field('allowDuplicates', 'true')
      .expect(201);
  const totals = (account: E2eAccount, query: string) =>
    as(account, request(server()).get(`/transactions/totals?${query}`));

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

  it('adds up the filter as a whole, a selection on its own, and leaves other workspaces out', async () => {
    const groceries = await categoryOf(owner, 'Totals groceries');
    await spend(owner, groceries, 'ACME Market', '12.50');
    await spend(owner, groceries, 'ACME Market', '30.00');
    await spend(owner, groceries, 'ACME Bakery', '4.20');
    await spend(stranger, await categoryOf(stranger, 'Totals groceries'), 'ACME Market', '999.00');

    const market = await totals(owner, 'q=ACME%20Market').expect(200);
    expect(market.body).toMatchObject({ rows: 2, transfers: 0, unconfirmed: 0, excluded: 0 });
    expect(market.body.currencies).toEqual([{ currency: 'EUR', spending: 42.5, income: 0 }]);

    const everything = await totals(owner, '').expect(200);
    expect(everything.body.currencies[0].spending).toBeCloseTo(46.7, 2);

    const rows = await dataSource.query(
      'SELECT id FROM transactions WHERE workspace_id = $1 AND counterparty_name = $2 ORDER BY amount',
      [owner.workspaceId, 'ACME Bakery'],
    );
    const picked = await totals(owner, `ids=${rows[0].id}`).expect(200);
    expect(picked.body).toMatchObject({ rows: 1 });
    expect(picked.body.currencies).toEqual([{ currency: 'EUR', spending: 4.2, income: 0 }]);
  });

  it('names rows it leaves out, and refuses ids that are not ids', async () => {
    const groceries = await categoryOf(owner, 'Totals kiosks');
    await spend(owner, groceries, 'ACME Kiosk', '10.00');
    await dataSource.query(
      'UPDATE transactions SET excluded_from_budgets = true WHERE workspace_id = $1 AND counterparty_name = $2',
      [owner.workspaceId, 'ACME Kiosk'],
    );
    const kiosk = await totals(owner, 'q=ACME%20Kiosk').expect(200);
    expect(kiosk.body).toMatchObject({ rows: 1, excluded: 1, currencies: [] });
    await totals(owner, 'ids=not-an-id').expect(400);
  });
});
