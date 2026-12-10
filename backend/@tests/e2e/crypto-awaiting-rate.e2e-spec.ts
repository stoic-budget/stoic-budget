vi.mock('franc', () => ({
  franc: () => 'und',
}));

import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { deleteUserByEmail, e2eTestingModule, registerAccount } from './helpers/e2e-app';
import { stubRateProviders } from './helpers/money-fixture';

/** An imported row with no rate leaves the figures unknown, and the rate alone books it. */
describe('A crypto row waiting for an exchange rate (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `crypto-awaiting-${Date.now()}@example.com`;

  beforeAll(async () => {
    stubRateProviders();
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
  });

  afterAll(async () => {
    await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  it('names the currency, keeps the sum unknown, and books the row once the rate is set', async () => {
    const owner = await registerAccount(app, email, 'Member One');
    const call = (method: 'get' | 'post' | 'patch', url: string) =>
      request(app.getHttpServer())
        [method](url)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId);
    await call('patch', `/workspaces/${owner.workspaceId}`).send({ currency: 'ISK' }).expect(200);
    const today = new Date().toISOString().slice(0, 10);
    const csv = [
      'Timestamp,Transaction Type,Asset,Quantity Transacted,Spot Price Currency,Subtotal,Total (inclusive of fees)',
      `${today}T10:00:00Z,Rewards Income,ETH,0.5,NOK,1000,1000`,
    ].join('\n');

    const imported = await call('post', '/crypto/import')
      .attach('file', Buffer.from(csv), 'coinbase.csv')
      .expect(201);
    expect(imported.body).toMatchObject({ imported: 0, missingRates: ['NOK'] });

    const waiting = (await call('get', '/crypto/summary').expect(200)).body;
    expect(waiting).toMatchObject({ income: null, cost: null, missing: expect.anything() });
    expect(waiting.missingRates).toContain('NOK');

    const coverage = (await call('get', '/exchange-rates/coverage').expect(200)).body;
    const offer = coverage.currencies.find((item: { currency: string }) => item.currency === 'NOK');
    expect(offer).toMatchObject({ firstMissingDay: today });
    await call('post', '/exchange-rates/manual')
      .send({ from: 'NOK', to: 'ISK', rate: 13, date: today })
      .expect(201);

    await vi.waitFor(async () => {
      const filled = (await call('get', '/crypto/summary').expect(200)).body;
      expect(filled.income).toBe(13000);
      expect(filled.missingRates ?? []).not.toContain('NOK');
    });
  });
});
