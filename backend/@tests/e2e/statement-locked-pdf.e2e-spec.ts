import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { PdfPasswordRequiredError } from '../../src/common/utils/pdf-locked.util';
import { extractTextFromPdf } from '../../src/common/utils/pdf-parser.util';
import { BankName, FileType, Statement, StatementStatus } from '../../src/entities/statement.entity';
import { Transaction } from '../../src/entities/transaction.entity';
import { pdfTextBeforeDetection } from '../../src/modules/parsing/helpers/pdf-text-before-detection.helper';
import { StatementProcessingService } from '../../src/modules/parsing/services/statement-processing.service';
import { StatementRejected } from '../../src/modules/parsing/services/statement-rejected';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/** Made with qpdf from one invented statement; see the fixtures' README. */
const FIXTURES = path.join(__dirname, '..', 'fixtures', 'locked-pdf');
const LOCKED = 'statement-locked.pdf'; // AES-256, opens only with its password
const LOCKED_RC4 = 'statement-locked-rc4.pdf'; // the older 128-bit RC4 lock, same password
const OWNER_LOCKED = 'statement-owner-locked.pdf'; // AES-256, locked only against copying and editing
const TRUNCATED = 'statement-truncated.pdf'; // not locked, cut off part way: no reader opens it
/** Reading a locked file stops at its first page read: seconds, not the minutes it took (#1773). */
const FAST_MS = 10_000;

/**
 * A PDF that does not open without its password is a statement that says so,
 * at once: nothing is read, no transaction and no period appear, and the queue
 * does not try it again. A PDF locked only against editing opens as any other.
 */
describe('A password-protected PDF statement (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let processing: StatementProcessingService;
  let owner: E2eAccount;
  const email = `locked-pdf-${Date.now()}@example.com`;
  const copies: string[] = [];

  const seed = async (fixture: string) => {
    // Where an upload keeps its file: a copy, as the processing may write next to it.
    const filePath = path.join(os.tmpdir(), `locked-pdf-e2e-${Date.now()}-${copies.length}.pdf`);
    await fs.promises.copyFile(path.join(FIXTURES, fixture), filePath);
    copies.push(filePath);
    return dataSource.getRepository(Statement).save({
      userId: owner.userId,
      workspaceId: owner.workspaceId,
      fileName: fixture,
      filePath,
      fileType: FileType.PDF,
      fileSize: (await fs.promises.stat(filePath)).size,
      fileHash: `locked-pdf-${Date.now()}-${copies.length}`,
      bankName: BankName.OTHER,
      status: StatementStatus.UPLOADED,
      currency: 'USD',
    });
  };
  const stored = (id: string) => dataSource.getRepository(Statement).findOneByOrFail({ id });
  const rowsOf = (statementId: string) =>
    dataSource.getRepository(Transaction).find({ where: { statementId } });

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    processing = moduleFixture.get(StatementProcessingService);
    owner = await registerAccount(app, email, 'Member One');
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
    await Promise.all(copies.map(file => fs.promises.rm(file, { force: true })));
  });

  it.each([LOCKED, LOCKED_RC4])('reads %s as locked, at once', async fixture => {
    const started = Date.now();
    await expect(extractTextFromPdf(path.join(FIXTURES, fixture))).rejects.toBeInstanceOf(
      PdfPasswordRequiredError,
    );
    expect(Date.now() - started).toBeLessThan(FAST_MS);
  });

  it.each([
    LOCKED,
    LOCKED_RC4,
  ])('files %s as locked within seconds, with no transaction and no period', async fixture => {
    const statement = await seed(fixture);

    const started = Date.now();
    const outcome = await processing.processStatement(statement.id).catch(error => error);
    expect(Date.now() - started).toBeLessThan(FAST_MS);
    // Final: the queue gives up on it instead of reading it again.
    expect(outcome).toBeInstanceOf(StatementRejected);

    const saved = await stored(statement.id);
    expect(saved.status).toBe(StatementStatus.ERROR);
    expect(saved.errorMessage).toBe('This PDF is locked with a password');
    expect(saved.parsingDetails?.passwordRequired).toBe(true);
    // Stopped before the bank was looked for: no parser and no OCR ever read it.
    expect(saved.parsingDetails?.detectedBank).toBeUndefined();
    expect(saved.parsingDetails?.parserUsed).toBeUndefined();
    expect(saved.statementDateFrom).toBeNull();
    expect(saved.statementDateTo).toBeNull();
    expect(saved.totalTransactions).toBe(0);
    expect(await rowsOf(statement.id)).toHaveLength(0);
  });

  it('reads a broken PDF that is not locked as before: no lock, the old error path', async () => {
    const file = path.join(FIXTURES, TRUNCATED);
    const error = await extractTextFromPdf(file).catch(failure => failure);
    expect(error).not.toBeInstanceOf(PdfPasswordRequiredError);
    expect(String(error?.message)).toContain('pdfplumber exited with code 1');

    const parsingDetails: NonNullable<Statement['parsingDetails']> = {};
    const logs: string[] = [];
    const text = await pdfTextBeforeDetection(file, parsingDetails, (_level, message) =>
      logs.push(message),
    );
    expect(text).toBeUndefined();
    expect(parsingDetails.passwordRequired).toBeUndefined();
    expect(logs).toEqual([expect.stringContaining('PDF text extraction failed before detection')]);
  });

  it('tells the statements list and the user the file is locked', async () => {
    const statement = await seed(LOCKED);
    await processing.processStatement(statement.id).catch(() => undefined);

    // The notification says what happened and what to do, not "failed to process".
    let notices: { title: string; message: string }[] = [];
    for (let tries = 0; tries < 50 && notices.length === 0; tries++) {
      await new Promise(resolve => setTimeout(resolve, 100));
      notices = await dataSource.query(
        'SELECT title, message FROM notifications WHERE entity_id = $1',
        [statement.id],
      );
    }
    expect(notices).toEqual([
      {
        title: 'Statement locked with a password',
        message: `"${LOCKED}" is locked with a password. Upload a copy without the password`,
      },
    ]);

    const list = await request(app.getHttpServer())
      .get('/statements')
      .set('Authorization', `Bearer ${owner.token}`)
      .set('x-workspace-id', owner.workspaceId)
      .expect(200);
    const item = list.body.data.find((row: { id: string }) => row.id === statement.id);
    expect(item).toMatchObject({ status: 'error', parsingDetails: { passwordRequired: true } });
  });

  it('reads a PDF locked only against editing as any other', async () => {
    const statement = await seed(OWNER_LOCKED);

    const read = await processing.processStatement(statement.id);

    expect(read.status).not.toBe(StatementStatus.ERROR);
    expect(read.parsingDetails?.passwordRequired).toBeUndefined();
    const rows = await rowsOf(statement.id);
    expect(rows.map(row => row.counterpartyName).join(' | ')).toContain('ACME Store');
    expect(rows).toHaveLength(2);
  });
});
