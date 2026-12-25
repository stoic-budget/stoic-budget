import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import { PDFDocument, rgb } from 'pdf-lib';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { OcrService } from '../../src/modules/parsing/services/ocr.service';
import { deleteUserByEmail, e2eTestingModule, registerAccount } from './helpers/e2e-app';

// Pages are not rendered here (no poppler on every runner): a page "image" names its page.
vi.mock('../../src/common/utils/pdf-rasterize.util', () => ({
  rasterizePdfPage: async (_pdf: Buffer, page: number) => Buffer.from(`page-${page}`),
}));

/** The invented scan: items and total on the first pages, nothing after. */
const PAGE_TEXT: Record<number, string> = {
  1: 'ACME Store\n18.11.2026\nWireless Buds 40.00\nCharging Case 10.00',
  2: 'Gift wrap 5.00\nTOTAL 55.00 USD',
};
const PAGE_COUNT = 8;
const NOTE = `scan_pages_not_read:${OcrService.MAX_SCANNED_PDF_PAGES}:${PAGE_COUNT}`;

describe('a long scanned receipt says which pages were read', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let token: string;
  let workspaceId: string;
  const email = `scan-pages-${Date.now()}@example.com`;
  const auth = (req: request.Test) =>
    req.set('Authorization', `Bearer ${token}`).set('x-workspace-id', workspaceId);
  const api = () => request(app.getHttpServer());

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    // OCR itself is not under test: each page reads as its invented text.
    vi.spyOn(moduleFixture.get(OcrService), 'extractTextFromImage').mockImplementation(
      async image => {
        const page = Number(/^page-(\d+)$/.exec(image.toString())?.[1]);
        const text = PAGE_TEXT[page] ?? '';
        return { text, confidence: text ? 0.9 : 0, language: 'eng', preprocessed: true };
      },
    );
    const account = await registerAccount(app, email, 'Member One');
    token = account.token;
    workspaceId = account.workspaceId;
  });

  afterAll(async () => {
    try {
      await deleteUserByEmail(dataSource, email);
    } finally {
      await app.close();
    }
  });

  it('notes the pages left unread on the receipt and its statement, and keeps it through a re-check', async () => {
    const pdf = await PDFDocument.create();
    for (let page = 0; page < PAGE_COUNT; page += 1) {
      pdf
        .addPage([300, 400])
        .drawRectangle({ x: 20, y: 20, width: 100, height: 100, color: rgb(0.8, 0.8, 0.8) });
    }
    const upload = await auth(api().post('/statements/upload-receipt'))
      .attach('files', Buffer.from(await pdf.save()), {
        filename: 'scan.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);
    const statementId: string = upload.body.data[0].id;

    const statement = await auth(api().get(`/statements/${statementId}`)).expect(200);
    expect((statement.body.data ?? statement.body).parsingDetails.warnings).toEqual([NOTE]);

    const [{ id: receiptId }] = await dataSource.query(
      'SELECT id FROM receipts WHERE statement_id = $1',
      [statementId],
    );
    const receipt = await auth(api().get(`/receipts/${receiptId}`)).expect(200);
    const parsed = (receipt.body.data ?? receipt.body).parsedData;
    expect(parsed.amount).toBe(55);
    expect(parsed.validationIssues).toContain(NOTE);

    await auth(api().post(`/statements/${statementId}/recheck`)).expect(200);
    const rechecked = await auth(api().get(`/statements/${statementId}`)).expect(200);
    expect((rechecked.body.data ?? rechecked.body).parsingDetails.warnings).toContain(NOTE);
  });
});
