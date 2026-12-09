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

/** A new yen invoice is priced in whole yen; one issued before keeps its hundredths (#1216). */
describe('Yen invoices by pricing version (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `invoice-yen-${Date.now()}@example.com`;
  let owner: E2eAccount;
  let clientId: string;
  let taxRateId: string;

  const send = (method: 'post' | 'put' | 'get', url: string, body?: object) =>
    request(app.getHttpServer())
      [method](url)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('x-workspace-id', owner.workspaceId)
      .send(body);
  const lineItems = () => [
    { description: 'Design work', quantity: 3, unitPrice: 333.33, taxRateId },
    { description: 'Handling', quantity: 1, unitPrice: 0.5 },
  ];
  /** The draft as it reads back: the create call answers only its id. */
  const draft = async (currency: string) => {
    const created = await send('post', '/invoices', {
      clientId,
      issueDate: '2026-03-01',
      dueDate: '2026-03-15',
      currency,
      lineItems: lineItems(),
    }).expect(201);
    return send('get', `/invoices/${created.body.id}`).expect(200);
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, email, 'Invoice Yen Owner');
    clientId = (
      await send('post', '/clients', { name: 'ACME Store', email: 'billing@example.com', currency: 'JPY' }).expect(
        201,
      )
    ).body.id;
    taxRateId = (await send('post', '/tax-rates', { name: 'Reduced 10%', rate: 10 }).expect(201)).body.id;
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('prices a new JPY invoice in whole yen and stores version 3', async () => {
    const { body } = await draft('JPY');

    expect(body.pricingVersion).toBe(3);
    // 999.99 -> 1000 net at 10 % = 100, 0.50 -> 1: 1001 net, 100 tax, 1101 gross.
    expect(Number(body.subtotal)).toBe(1001);
    expect(Number(body.taxTotal)).toBe(100);
    expect(Number(body.total)).toBe(1101);
  });

  it('keeps hundredths for the same lines in a euro invoice', async () => {
    const { body } = await draft('EUR');

    expect(body.pricingVersion).toBe(3);
    expect(Number(body.subtotal)).toBe(1000.49);
    expect(Number(body.total)).toBe(1100.49);
  });

  it.each([1, 2])('an invoice of version %i is priced as before when it is saved again', async version => {
    const { body } = await draft('JPY');
    await dataSource.query('UPDATE invoices SET pricing_version = $1 WHERE id = $2', [version, body.id]);

    const saved = await send('put', `/invoices/${body.id}`, { lineItems: lineItems() }).expect(200);

    expect(saved.body.pricingVersion).toBe(version);
    expect(Number(saved.body.subtotal)).toBe(1000.49);
    expect(Number(saved.body.taxTotal)).toBe(100);
    expect(Number(saved.body.total)).toBe(1100.49);
  });

  it('serves the pricing version on the saved invoice', async () => {
    const { body } = await draft('KRW');
    const read = await send('get', `/invoices/${body.id}`).expect(200);

    expect(read.body.pricingVersion).toBe(3);
    expect(Number(read.body.total)).toBe(1101);
  });
});
