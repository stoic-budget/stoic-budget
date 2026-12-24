import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

async function receiptPdf(lines: string[]): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([400, 400]);
  lines.forEach((text, index) => {
    page.drawText(text, { x: 40, y: 360 - index * 20, size: 11, font });
  });
  return Buffer.from(await doc.save());
}

/** A receipt's numeric date: a dot reads day first, a guess is said (#1796). */
describe('Receipt date order (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `receipt-dotted-date-${Date.now()}@example.com`;
  let owner: E2eAccount;

  const upload = async (lines: string[]) => {
    const res = await request(app.getHttpServer())
      .post('/receipts/upload')
      .set('Authorization', `Bearer ${owner.token}`)
      .set('x-workspace-id', owner.workspaceId)
      .attach('files', await receiptPdf(lines), {
        filename: 'receipt.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);
    const [{ parsed_data }] = await dataSource.query(
      'SELECT parsed_data FROM receipts WHERE id = $1 AND workspace_id = $2',
      [res.body.receipts[0].id, owner.workspaceId],
    );
    return {
      id: res.body.receipts[0].id as string,
      ...(parsed_data as { date?: string; currency?: string; validationIssues?: string[] }),
    };
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    owner = await registerAccount(app, email, 'Member One');
  });

  afterAll(async () => {
    if (dataSource && owner) {
      await dataSource.query('DELETE FROM receipts WHERE workspace_id = $1', [owner.workspaceId]);
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('reads a dotted date on a dollar receipt day first, noting the US reading', async () => {
    const parsed = await upload([
      'ACME Store',
      'Date: 09.11.2026',
      'Thank you for shopping with us',
      'TOTAL 6.00 USD',
    ]);

    expect(parsed.currency).toBe('USD');
    expect(parsed.date).toBe('2026-11-09');
    expect(parsed.validationIssues).toContain('date_order_guessed:2026-11-09:2026-09-11');
  });

  it('reads a dotted date on a euro receipt day first, with nothing to note', async () => {
    const parsed = await upload([
      'ACME Store',
      'Date: 05.10.2026',
      'Thank you for shopping with us',
      'TOTAL 30.00 EUR',
    ]);

    expect(parsed.date).toBe('2026-10-05');
    expect(parsed.validationIssues ?? []).toEqual([]);
  });

  it('says a slash date that reads both ways was guessed, with both readings', async () => {
    const parsed = await upload([
      'Example Kiosk',
      'Date: 07/08/2026',
      'Thank you for shopping with us',
      'TOTAL 6.00 USD',
    ]);

    expect(parsed.date).toBe('2026-07-08');
    expect(parsed.validationIssues).toContain('date_order_guessed:2026-07-08:2026-08-07');
  });

  it('keeps "Date is right" on the receipt, next to the note', async () => {
    const parsed = await upload([
      'Example Kiosk',
      'Date: 07/08/2026',
      'Thank you for shopping with us',
      'TOTAL 6.00 GBP',
    ]);
    expect(parsed.date).toBe('2026-08-07');

    await request(app.getHttpServer())
      .patch(`/receipts/${parsed.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('x-workspace-id', owner.workspaceId)
      .send({ parsedData: { dateOrderConfirmed: '2026-08-07' } })
      .expect(200);

    const [{ parsed_data }] = await dataSource.query(
      'SELECT parsed_data FROM receipts WHERE id = $1 AND workspace_id = $2',
      [parsed.id, owner.workspaceId],
    );
    expect(parsed_data).toMatchObject({
      date: '2026-08-07',
      dateOrderConfirmed: '2026-08-07',
      validationIssues: ['date_order_guessed:2026-08-07:2026-07-08'],
    });
  });

  it.each([
    ['markup', '<img src=x onerror=alert(1)>'],
    ['an overlong value', `2026-08-07${'7'.repeat(5000)}`],
    ['no real day', '2026-02-30'],
  ])('refuses %s as a confirmed date', async (_case, value) => {
    const parsed = await upload(['Example Kiosk', 'Date: 07/08/2026', 'TOTAL 6.00 GBP']);

    await request(app.getHttpServer())
      .patch(`/receipts/${parsed.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('x-workspace-id', owner.workspaceId)
      .send({ parsedData: { dateOrderConfirmed: value } })
      .expect(400);

    const [{ parsed_data }] = await dataSource.query(
      'SELECT parsed_data FROM receipts WHERE id = $1 AND workspace_id = $2',
      [parsed.id, owner.workspaceId],
    );
    expect(parsed_data.dateOrderConfirmed).toBeUndefined();
  });
});
