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
  const create = (currency: string, items = lineItems()) =>
    send('post', '/invoices', {
      clientId,
      issueDate: '2026-03-01',
      dueDate: '2026-03-15',
      currency,
      lineItems: items,
    });
  /**
   * Half yen cannot be typed into a new yen invoice (it is refused), so these lines are typed in euro and the
   * draft is turned into one in `currency` and saved again, as a draft carried over from before would be.
   */
  const draft = async (currency: string) => {
    const created = await create('EUR').expect(201);
    await dataSource.query('UPDATE invoices SET currency = $1 WHERE id = $2', [currency, created.body.id]);
    await send('put', `/invoices/${created.body.id}`, {}).expect(200);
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

  it('takes a new yen invoice typed in whole yen', async () => {
    const created = await create('JPY', [
      { description: 'Design work', quantity: 3, unitPrice: 333, taxRateId },
      { description: 'Handling', quantity: 1.5, unitPrice: 100 },
    ]).expect(201);

    const read = await send('get', `/invoices/${created.body.id}`).expect(200);
    expect(Number(read.body.subtotal)).toBe(1149);
  });

  it('refuses half a yen on a new yen invoice and names the line', async () => {
    const refused = await create('JPY').expect(400);

    expect(refused.body.error).toMatchObject({
      code: 'INVOICE_FRACTIONAL_UNITS',
      params: { line: 1, currency: 'JPY' },
    });
  });

  it('refuses half a yen when a draft is edited into yen, by its lines or by its currency', async () => {
    const eur = await create('EUR').expect(201);
    const yen = await create('JPY', [{ description: 'Handling', quantity: 1, unitPrice: 100 }]).expect(201);

    const byCurrency = await send('put', `/invoices/${eur.body.id}`, { currency: 'JPY' }).expect(400);
    const byLines = await send('put', `/invoices/${yen.body.id}`, { lineItems: lineItems() }).expect(400);

    expect(byCurrency.body.error.code).toBe('INVOICE_FRACTIONAL_UNITS');
    expect(byLines.body.error.code).toBe('INVOICE_FRACTIONAL_UNITS');
  });

  it('names the line and the figure that has more than 2 decimals, on a new invoice and a draft (#2079)', async () => {
    const draftEur = await create('EUR').expect(201);

    const quantity = await create('EUR', [
      { description: 'Design work', quantity: 1, unitPrice: 50 },
      { description: 'Support hours', quantity: 0.333, unitPrice: 90 },
    ]).expect(400);
    const unitPrice = await send('put', `/invoices/${draftEur.body.id}`, {
      lineItems: [{ description: 'Design work', quantity: 1, unitPrice: 1.234 }],
    }).expect(400);

    expect(quantity.body.error).toMatchObject({ code: 'INVOICE_LINE_QUANTITY_DECIMALS', params: { line: 2 } });
    expect(unitPrice.body.error).toMatchObject({ code: 'INVOICE_LINE_UNIT_PRICE_DECIMALS', params: { line: 1 } });
  });

  it('refuses a discount with more than 2 decimals at the request schema, before the line checks', async () => {
    const refused = await send('post', '/invoices', {
      clientId,
      issueDate: '2026-03-01',
      currency: 'EUR',
      lineItems: [{ description: 'Design work', quantity: 1, unitPrice: 50, adjustmentPercent: -12.345 }],
    }).expect(400);

    expect(refused.body.error.code).toBe('REQUEST_INVALID');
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
