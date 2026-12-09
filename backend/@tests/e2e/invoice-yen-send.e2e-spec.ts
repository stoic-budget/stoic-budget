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

/** An issued yen invoice and its credit note: whole yen when new, hundredths when issued before (#1216). */
describe('Sending and crediting a yen invoice (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `invoice-yen-send-${Date.now()}@example.com`;
  let owner: E2eAccount;
  let clientId: string;

  const call = (method: 'post' | 'put' | 'get', url: string, body?: object) =>
    request(app.getHttpServer())
      [method](url)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('x-workspace-id', owner.workspaceId)
      .send(body);
  /** A sent invoice of the given pricing version, and its public share token. */
  const issued = async (version: number) => {
    // Half yen cannot be typed into a new yen invoice (it is refused), so the lines are typed in euro and the
    // draft is turned into a yen one of the given version, as a draft carried over from before would be.
    const created = await call('post', '/invoices', {
      clientId,
      issueDate: '2026-03-01',
      dueDate: '2026-03-15',
      currency: 'EUR',
      lineItems: [
        { description: 'Design work', quantity: 3, unitPrice: 333.33 },
        { description: 'Handling', quantity: 1, unitPrice: 0.5 },
      ],
    }).expect(201);
    await dataSource.query("UPDATE invoices SET pricing_version = $1, currency = 'JPY' WHERE id = $2", [
      version,
      created.body.id,
    ]);
    await call('put', `/invoices/${created.body.id}/send`).expect(200);
    const [row] = await dataSource.query('SELECT share_token, total FROM invoices WHERE id = $1', [created.body.id]);
    return { id: created.body.id as string, token: row.share_token as string, total: Number(row.total) };
  };
  const credit = (invoiceId: string, amount: number) =>
    call('post', '/credit-notes', { applications: [{ invoiceId, amount }] }).expect(201);

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, email, 'Invoice Yen Send Owner');
    await call('put', '/business-profile', { legalName: 'ACME Studio', addressLines: '1 Example Street' }).expect(200);
    clientId = (
      await call('post', '/clients', { name: 'ACME Store', email: 'billing@example.com', currency: 'JPY' }).expect(201)
    ).body.id;
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('a new invoice is issued, shown on the public page and drawn as a PDF in whole yen', async () => {
    const { id, token, total } = await issued(3);

    expect(total).toBe(1001);
    const page = await request(app.getHttpServer()).get(`/public/invoices/${token}`).expect(200);
    expect(page.body).toMatchObject({ pricingVersion: 3, total: '1001.00' });
    expect(page.body.lines.map((line: { amount: string }) => line.amount)).toEqual(['1000', '1']);
    await call('get', `/invoices/${id}/pdf`).expect(200);
  });

  it('a partial credit of a new invoice is a whole number of yen', async () => {
    const { id } = await issued(3);

    const note = await credit(id, 250.5);

    expect(Number(note.body.total) % 1).toBe(0);
    expect(Number(note.body.total)).toBeLessThanOrEqual(251);
    expect(note.body.pricingVersion).toBe(3);
  });

  it('a full credit of a new invoice stores the invoice total, to the yen', async () => {
    const { id, total } = await issued(3);

    const note = await credit(id, total);

    expect(Number(note.body.total)).toBe(total);
  });

  it.each([1, 2])('an invoice issued under version %i keeps cents on the page and in its credit', async version => {
    const { id, token, total } = await issued(version);

    expect(total).toBe(1000.49);
    const page = await request(app.getHttpServer()).get(`/public/invoices/${token}`).expect(200);
    expect(page.body.lines.map((line: { amount: string }) => line.amount)).toEqual(['999.99', '0.5']);
    const note = await credit(id, 250.25);
    expect(Number(note.body.total)).toBe(250.25);
    expect(note.body.pricingVersion).toBe(version);
  });
});
