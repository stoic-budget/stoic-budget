import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { StockPriceService } from '../../src/modules/investments/stock-price.service';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/** A holding's ticker changed in place takes the new ticker's quote, not the old one's (#1373). */
describe('Holding edit (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const email = `holding-edit-${stamp}@example.com`;
  const otherEmail = `holding-edit-other-${stamp}@example.com`;
  let owner: E2eAccount;
  let other: E2eAccount;
  let accountId: string;

  // A fixed quote source: ACME in dollars, EXMP in euros, nothing else.
  const QUOTES = new Map([
    ['ACME.US', { symbol: 'ACME.US', price: 7, currency: 'USD', at: new Date() }],
    ['EXMP.US', { symbol: 'EXMP.US', price: 20, currency: 'EUR', at: new Date() }],
  ]);

  const as = (user: E2eAccount, req: request.Test) =>
    req.set('Authorization', `Bearer ${user.token}`).set('x-workspace-id', user.workspaceId);
  const server = () => app.getHttpServer();
  const addHolding = (body: Record<string, unknown>) =>
    as(owner, request(server()).post(`/investments/accounts/${accountId}/holdings`))
      .send({ assetClass: 'stock', quantity: 10, priceCurrency: 'USD', ...body })
      .expect(201);

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    vi.spyOn(app.get(StockPriceService), 'getPrices').mockImplementation(async symbols => {
      return new Map([...QUOTES].filter(([symbol]) => symbols.includes(symbol)));
    });
    owner = await registerAccount(app, email, 'Member One');
    other = await registerAccount(app, otherEmail, 'Member Two');
    const account = await as(owner, request(server()).post('/investments/accounts'))
      .send({ name: 'Brokerage', kind: 'investment' })
      .expect(201);
    accountId = account.body.id;
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
      await deleteUserByEmail(dataSource, otherEmail);
    }
    await app.close();
  });

  it('quotes a new ticker and renames a holding named after the old one', async () => {
    const added = await addHolding({ symbol: 'ACME' });
    expect(added.body).toMatchObject({ name: 'ACME.US', price: 7, priceSource: 'auto' });

    const edited = await as(owner, request(server()).patch(`/investments/holdings/${added.body.id}`))
      .send({ symbol: 'EXMP' })
      .expect(200);

    expect(edited.body).toMatchObject({
      symbol: 'EXMP.US',
      name: 'EXMP.US',
      price: 20,
      priceCurrency: 'EUR',
      priceSource: 'auto',
    });
  });

  it('leaves a ticker the source cannot quote unpriced, not at the old ticker price', async () => {
    const added = await addHolding({ symbol: 'ACME', name: 'ACME Index Fund' });

    const edited = await as(owner, request(server()).patch(`/investments/holdings/${added.body.id}`))
      .send({ symbol: 'NOPE' })
      .expect(200);

    expect(edited.body).toMatchObject({
      symbol: 'NOPE.US',
      name: 'ACME Index Fund',
      price: 0,
      priceSource: 'manual',
      pricedAt: null,
    });
  });

  it('keeps a typed price when a ticker given later cannot be quoted', async () => {
    const added = await addHolding({ name: 'Example Fund', price: 50 });

    const edited = await as(owner, request(server()).patch(`/investments/holdings/${added.body.id}`))
      .send({ symbol: 'NOPE' })
      .expect(200);

    expect(edited.body).toMatchObject({ symbol: 'NOPE.US', price: 50, priceSource: 'manual' });
  });

  it('does not let another workspace change the ticker', async () => {
    const added = await addHolding({ symbol: 'ACME' });

    await as(other, request(server()).patch(`/investments/holdings/${added.body.id}`))
      .send({ symbol: 'EXMP' })
      .expect(404);

    const [row] = await dataSource.query('SELECT symbol, price FROM investment_holdings WHERE id = $1', [
      added.body.id,
    ]);
    expect(row.symbol).toBe('ACME.US');
    expect(Number(row.price)).toBe(7);
  });
});
