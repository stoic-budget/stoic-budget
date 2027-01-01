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
/** Which of the pages OCR makes out; none of them is a scan that could not be read. */
let readable = true;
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
        const text = (readable && PAGE_TEXT[page]) || '';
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

  it('reads a scan that could not be read again when its file is uploaded again', async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage([300, 400]).drawRectangle({ x: 20, y: 20, width: 50, height: 50 });
    const bytes = Buffer.from(await pdf.save());
    const upload = async () => {
      const answer = await auth(api().post('/statements/upload-receipt'))
        .attach('files', bytes, { filename: 'again.pdf', contentType: 'application/pdf' })
        .expect(201);
      const id: string = answer.body.data[0].id;
      const receipts = await dataSource.query(
        'SELECT parsed_data, deleted_at FROM receipts WHERE statement_id = $1',
        [id],
      );
      expect(receipts).toHaveLength(1);
      return { id, receipt: receipts[0] };
    };

    readable = false;
    const unread = await upload();
    expect(unread.receipt.parsed_data.validationIssues).toContain('scan_not_read');
    expect((await upload()).id).toBe(unread.id);

    readable = true;
    PAGE_TEXT[1] += '\nTOTAL 50.00 USD';
    const read = await upload();
    expect(read.id).not.toBe(unread.id);
    expect(read.receipt.parsed_data).toMatchObject({ amount: 50, currency: 'USD' });
    expect((await upload()).id).toBe(read.id);

    // The unread document waits in the trash, and only the read one is live.
    const live = await dataSource.query(
      'SELECT id FROM statements WHERE workspace_id = $1 AND file_name = $2 AND deleted_at IS NULL',
      [workspaceId, 'again.pdf'],
    );
    expect(live).toEqual([{ id: read.id }]);
    const [old] = await dataSource.query(
      'SELECT deleted_at FROM receipts WHERE statement_id = $1',
      [unread.id],
    );
    expect(old.deleted_at).not.toBeNull();
  });
});
