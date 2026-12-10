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
import { stubRateProviders } from './helpers/money-fixture';

const HEADER =
  'ID,Timestamp,Transaction Type,Asset,Quantity Transacted,Price Currency,Price at Transaction,Subtotal,Total (inclusive of fees and/or spread),Fees and/or Spread,Notes';
/** NOK has no rate to the workspace's ISK; ISK rows need none. */
const trade = (id: string, day: string, kind: 'Buy' | 'Sell', total: number, currency = 'ISK') =>
  `${id},${day}T10:00:00Z,${kind},ETH,1,${currency},${total},${total}.00,${total}.00,0.00,${kind} ETH`;

/** While a purchase or a sale waits for a rate, no gain that rests on it is a figure. */
describe('Realized gains with a crypto row waiting for a rate (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let owner: E2eAccount;
  const emails: string[] = [];

  beforeAll(async () => {
    stubRateProviders();
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
  });

  beforeEach(async () => {
    const email = `crypto-gains-${Date.now()}-${emails.length}@example.com`;
    emails.push(email);
    owner = await registerAccount(app, email, 'Member One');
    await call('patch', `/workspaces/${owner.workspaceId}`).send({ currency: 'ISK' }).expect(200);
  });

  afterAll(async () => {
    for (const email of emails) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  const call = (method: 'get' | 'post' | 'patch', url: string) =>
    request(app.getHttpServer())
      [method](url)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('x-workspace-id', owner.workspaceId);
  const importRows = (...rows: string[]) =>
    call('post', '/crypto/import')
      .attach('file', Buffer.from([HEADER, ...rows].join('\n')), {
        filename: 'export.csv',
        contentType: 'text/csv',
      })
      .expect(201);
  const get = async (url: string) => (await call('get', url).expect(200)).body;
  const named = {
    missingRates: ['NOK'],
    missing: [{ currency: 'NOK', firstDay: '2025-02-01' }],
  };

  it('names the currency of a waiting purchase that makes the cost unknown', async () => {
    await importRows(trade('b-1', '2025-02-01', 'Buy', 500, 'NOK'));

    const summary = await get('/crypto/summary');

    expect(summary).toMatchObject({ cost: null, realized: null });
    // Beside USD, which the live prices also lack here.
    expect(summary.missingRates).toContain('NOK');
    expect(summary.missing).toContainEqual(named.missing[0]);
  });

  it('states no gain for sales that follow a waiting sale', async () => {
    await importRows(
      trade('b-1', '2025-01-01', 'Buy', 1000),
      trade('b-2', '2025-01-02', 'Buy', 3000),
      trade('b-3', '2025-01-03', 'Buy', 5000),
      trade('s-1', '2025-02-01', 'Sell', 400, 'NOK'),
      trade('s-2', '2025-03-01', 'Sell', 4000),
    );

    const gains = await get('/crypto/gains?year=2025');

    expect(gains).toMatchObject({
      proceeds: null,
      cost: null,
      gain: null,
      incompleteCount: 1,
      ...named,
    });
    expect(gains.disposals).toMatchObject([
      { proceeds: 4000, cost: null, gain: null, costIncomplete: true },
    ]);
    const byOwner = await get('/crypto/gains/by-owner?year=2025');
    expect(byOwner).toMatchObject(named);
    expect(byOwner.byOwner[0].disposals).toMatchObject([{ cost: null, gain: null }]);
    const summary = await get('/crypto/summary');
    expect(summary).toMatchObject({ realized: null });
    expect(summary.missingRates).toContain('NOK');
    expect(summary.holdings).toMatchObject([
      { asset: 'ETH', avgCost: null, cost: null, realized: null, basisIncomplete: true },
    ]);
  });

  it('states no cost for a sale after a waiting purchase, and leaves earlier years alone', async () => {
    await importRows(
      trade('b-1', '2024-01-01', 'Buy', 1000),
      trade('s-1', '2024-06-01', 'Sell', 1500),
      trade('b-2', '2025-02-01', 'Buy', 500, 'NOK'),
      trade('b-3', '2025-02-02', 'Buy', 3000),
      trade('s-2', '2025-03-01', 'Sell', 4000),
    );

    expect(await get('/crypto/gains?year=2025')).toMatchObject({
      proceeds: 4000,
      cost: null,
      gain: null,
      ...named,
    });
    const before = await get('/crypto/gains?year=2024');
    expect(before).toMatchObject({ proceeds: 1500, cost: 1000, gain: 500, incompleteCount: 0 });
    expect(before.missingRates).toBeUndefined();
  });
});
