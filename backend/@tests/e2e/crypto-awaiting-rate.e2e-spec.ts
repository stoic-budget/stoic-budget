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

  it('leaves the gains and the Returns line unknown, naming the currency, while a sale waits', async () => {
    const email2 = `crypto-awaiting-sale-${Date.now()}@example.com`;
    const owner = await registerAccount(app, email2, 'Member One');
    const call = (method: 'get' | 'post' | 'patch', url: string) =>
      request(app.getHttpServer())
        [method](url)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId);
    await call('patch', `/workspaces/${owner.workspaceId}`).send({ currency: 'USD' }).expect(200);
    const row = (day: string, type: string, quantity: number, currency: string) =>
      `${day}T10:00:00Z,${type},ETH,${quantity},${currency},1000,1000`;
    const csv = [
      'Timestamp,Transaction Type,Asset,Quantity Transacted,Spot Price Currency,Subtotal,Total (inclusive of fees)',
      row('2026-01-10', 'Buy', 1, 'USD'),
      row('2026-02-10', 'Sell', 0.4, 'DKK'),
    ].join('\n');
    await call('post', '/crypto/import')
      .attach('file', Buffer.from(csv), 'coinbase.csv')
      .expect(201);

    const gap = { currency: 'DKK', firstDay: '2026-02-10' };
    const gains = (await call('get', '/crypto/gains').expect(200)).body;
    expect(gains).toMatchObject({
      proceeds: null,
      cost: null,
      gain: null,
      missingRates: ['DKK'],
      missing: [gap],
    });

    const byOwner = (await call('get', '/crypto/gains/by-owner').expect(200)).body;
    expect(byOwner).toMatchObject({ missingRates: ['DKK'], missing: [gap] });

    const returns = (await call('get', '/investments/returns').expect(200)).body;
    const line = returns.sources.find((source: { kind: string }) => source.kind === 'crypto');
    expect(line).toMatchObject({ contributions: null, gain: null });
    expect(returns.flags).toContainEqual({ code: 'missing_fx', sourceId: 'crypto', detail: 'DKK' });
    expect(returns.missing).toContainEqual(gap);

    await deleteUserByEmail(dataSource, email2);
  });
});
