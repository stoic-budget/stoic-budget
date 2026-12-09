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

/** A tax rate with a third decimal is stored as typed and prices an invoice with it (plan D1). */
describe('Tax rate storage precision (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `storage-rate-${Date.now()}@example.com`;
  let owner: E2eAccount;

  const send = (method: 'post' | 'get', url: string, body?: object) =>
    request(app.getHttpServer())
      [method](url)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('x-workspace-id', owner.workspaceId)
      .send(body);

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, email, 'Storage Rate Owner');
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('keeps 8.255 % exactly and takes it into the invoice tax', async () => {
    const rate = (await send('post', '/tax-rates', { name: 'Local 8.255%', rate: 8.255 }).expect(201))
      .body;
    expect(Number(rate.rate)).toBe(8.255);
    const [stored] = await dataSource.query(`SELECT "rate"::text AS rate FROM "tax_rates" WHERE id = $1`, [
      rate.id,
    ]);
    expect(stored.rate).toBe('8.2550');

    const clientId = (
      await send('post', '/clients', { name: 'ACME Store', email: 'billing@example.com', currency: 'USD' }).expect(
        201,
      )
    ).body.id;
    const created = await send('post', '/invoices', {
      clientId,
      issueDate: '2026-03-01',
      dueDate: '2026-03-15',
      currency: 'USD',
      lineItems: [{ description: 'Design work', quantity: 1, unitPrice: 1000, taxRateId: rate.id }],
    }).expect(201);
    const invoice = (await send('get', `/invoices/${created.body.id}`).expect(200)).body;
    // 1000 x 8.255 % = 82.55 (a rate rounded to 8.26 would give 82.60).
    expect(Number(invoice.taxTotal)).toBe(82.55);
    expect(Number(invoice.total)).toBe(1082.55);
  });
});
