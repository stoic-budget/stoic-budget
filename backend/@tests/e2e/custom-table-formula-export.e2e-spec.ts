import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import * as xlsx from 'xlsx';
import { AppModule } from '../../src/app.module';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/** A formula column goes into a file as what it computes: a number, a flag, a date or text. */
describe('Custom table export of formula columns (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `table-formula-export-${Date.now()}@example.com`;
  let owner: E2eAccount;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();
  const binary = (res: request.Response, done: (error: Error | null, body: Buffer) => void) => {
    const chunks: Buffer[] = [];
    res.on('data', (chunk: Buffer) => chunks.push(chunk));
    res.on('end', () => done(null, Buffer.concat(chunks)));
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, email, 'Formula Export Owner');
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('writes numbers and flags as such, and keeps blanks blank and text guarded', async () => {
    const table = await as(request(server()).post('/custom-tables')).send({ name: 'Card' }).expect(201);
    const tableId = table.body.id as string;
    const column = async (body: Record<string, unknown>) =>
      (await as(request(server()).post(`/custom-tables/${tableId}/columns`)).send(body).expect(201))
        .body as { key: string };
    const item = await column({ title: 'Item', type: 'text' });
    const amount = await column({ title: 'Amount', type: 'number' });
    const fee = await column({ title: 'Fee', type: 'number' });
    const net = await column({
      title: 'Net',
      type: 'formula',
      config: { expression: `[${amount.key}] - [${fee.key}]` },
    });
    await column({ title: 'Big', type: 'formula', config: { expression: `[${amount.key}] > 20` } });
    // Declared numeric by its first branch, yet a blank on one row.
    await column({
      title: 'Positive',
      type: 'formula',
      config: { expression: `IF([${amount.key}] > 0, [${amount.key}], "")` },
    });
    // Declared numeric by its first branch, yet text on one row.
    await column({
      title: 'Label',
      type: 'formula',
      config: { expression: `IF([${amount.key}] > 0, 1, [${item.key}])` },
    });
    await as(request(server()).patch(`/custom-tables/${tableId}/view-settings/columns`))
      .send({ columnKey: net.key, aggregate: 'sum' })
      .expect(200);
    const spent = -12;
    const charge = 0.5;
    const refund = '-Refund note';
    await as(request(server()).post(`/custom-tables/${tableId}/rows`))
      .send({ data: { [item.key]: refund, [amount.key]: spent, [fee.key]: charge } })
      .expect(201);
    await as(request(server()).post(`/custom-tables/${tableId}/rows`))
      .send({ data: { [item.key]: 'ACME Store - Wireless Buds', [amount.key]: 30, [fee.key]: 0 } })
      .expect(201);

    const file = await as(request(server()).get(`/custom-tables/${tableId}/export`))
      .query({ format: 'xlsx' })
      .buffer(true)
      .parse(binary)
      .expect(200);
    const sheet = xlsx.read(file.body as Buffer, { type: 'buffer', cellFormula: true }).Sheets.Export;
    expect(sheet.D1.v).toBe('Net');
    expect(sheet.D2).toMatchObject({ t: 'n', v: spent - charge });
    expect(sheet.D3).toMatchObject({ t: 'n', v: 30 });
    // The footer's SUM adds real numbers once a spreadsheet recalculates it.
    expect(sheet.D4).toMatchObject({ f: 'SUM(D2:D3)', v: spent - charge + 30 });
    expect(sheet.E2).toMatchObject({ t: 'b', v: false });
    expect(sheet.E3).toMatchObject({ t: 'b', v: true });
    expect(sheet.F2?.v ?? '').toBe('');
    expect(sheet.F3).toMatchObject({ t: 'n', v: 30 });
    expect(sheet.G2).toMatchObject({ t: 's', v: `'${refund}` });
    expect(sheet.G3).toMatchObject({ t: 'n', v: 1 });

    const csv = await as(request(server()).get(`/custom-tables/${tableId}/export`))
      .query({ format: 'csv' })
      .expect(200);
    const lines = csv.text.replace(/^\uFEFF/, '').trim().split('\n');
    // A negative result is a number, not text that needs an apostrophe; text still gets one.
    expect(lines[1]).toBe(`'${refund},${spent},${charge},${spent - charge},FALSE,,'${refund}`);
  });
});
