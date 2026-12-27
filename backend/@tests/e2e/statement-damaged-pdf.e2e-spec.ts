import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { PdfDamagedError, PdfUnreadableError } from '../../src/common/utils/pdf-damaged.util';
import { PdfPasswordRequiredError } from '../../src/common/utils/pdf-locked.util';
import { extractTextFromPdf, extractTextLayerFromPdf } from '../../src/common/utils/pdf-parser.util';
import { resolvePythonExecutable, resolveScriptPath } from '../../src/common/utils/pdf-python.util';
import { BankName, FileType, Statement, StatementStatus } from '../../src/entities/statement.entity';
import { Transaction } from '../../src/entities/transaction.entity';
import { StatementProcessingService } from '../../src/modules/parsing/services/statement-processing.service';
import { pdfTextBeforeDetection } from '../../src/modules/parsing/helpers/pdf-text-before-detection.helper';
import { StatementRejected } from '../../src/modules/parsing/services/statement-rejected';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

const FIXTURES = path.join(__dirname, '..', 'fixtures', 'locked-pdf');
/** The invented statement packed by qpdf and cut off after 900 of its 1390 bytes; see the README. */
const TRUNCATED = path.join(FIXTURES, 'statement-truncated.pdf');
/** The same statement whole: it opens without a password. */
const WHOLE = path.join(FIXTURES, 'statement-owner-locked.pdf');
/** Plain text saved under a .pdf name: no PDF structure at all. */
const NOT_A_PDF = 'ACME Store - Wireless Buds 12.50\nSalary Member One 100.00\n';
/** A PDF header and nothing else: what upload lets through, as it checks only the first bytes. */
const HEADER_ONLY = '%PDF-1.7\n';
const DAMAGED_MESSAGE = "This PDF is damaged and can't be read";
const fixtureBytes = (name: string) => () => fs.readFileSync(path.join(FIXTURES, name));
/** It took about 110 s before (#2043): every bank's check read the file again. */
const FAST_MS = 10_000;

/**
 * Runs scripts/pdfplumber_parser.py on a file as Node does, after `prelude`
 * (Python run first in the same process, to put a fault into pdfminer).
 */
const runScript = (file: string, prelude = '') => {
  const code = [
    'import runpy, sys',
    prelude,
    `sys.argv = [${JSON.stringify(resolveScriptPath())}, ${JSON.stringify(file)}]`,
    'runpy.run_path(sys.argv[0], run_name="__main__")',
  ].join('\n');
  // A cap far above what any case here needs: a scan that backtracks ends as a failure, not a hang.
  return spawnSync(resolvePythonExecutable(), ['-c', code], { encoding: 'utf8', timeout: 120_000 });
};

/**
 * A file that does not open as a PDF (cut short during a download, or not a
 * PDF at all) is a statement that says so, at once: no bank is looked for,
 * nothing is read, no transaction and no period appear, and the queue does not
 * try it again.
 */
describe('A damaged PDF statement (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let processing: StatementProcessingService;
  let owner: E2eAccount;
  const email = `damaged-pdf-${Date.now()}@example.com`;
  const copies: string[] = [];

  const seed = async (fileName: string, bytes: Buffer | string) => {
    const filePath = path.join(os.tmpdir(), `damaged-pdf-e2e-${Date.now()}-${copies.length}.pdf`);
    await fs.promises.writeFile(filePath, bytes);
    copies.push(filePath);
    return dataSource.getRepository(Statement).save({
      userId: owner.userId,
      workspaceId: owner.workspaceId,
      fileName,
      filePath,
      fileType: FileType.PDF,
      fileSize: (await fs.promises.stat(filePath)).size,
      fileHash: `damaged-pdf-${Date.now()}-${copies.length}`,
      bankName: BankName.OTHER,
      status: StatementStatus.UPLOADED,
      currency: 'USD',
    });
  };
  /** Bytes in a file of their own, removed after the run. */
  const scratch = async (bytes: Buffer | string) => {
    const filePath = path.join(os.tmpdir(), `damaged-pdf-e2e-${Date.now()}-${copies.length}.pdf`);
    await fs.promises.writeFile(filePath, bytes);
    copies.push(filePath);
    return filePath;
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

  it('reads a PDF cut off part way as damaged, at once', async () => {
    const started = Date.now();
    await expect(extractTextFromPdf(TRUNCATED)).rejects.toBeInstanceOf(PdfDamagedError);
    expect(Date.now() - started).toBeLessThan(FAST_MS);
  });

  it.each([
    ['a PDF cut off part way', 'statement-cut-off.pdf', () => fs.readFileSync(TRUNCATED)],
    ['text saved as a PDF', 'statement-text.pdf', () => NOT_A_PDF],
    ['a PDF header and nothing after it', 'statement-header.pdf', () => HEADER_ONLY],
    // "Fast Web View" files, cut at 70 %: pdfminer read no page of the first and PDFium page 1
    // of 3 of the second, which became a statement with a third of its rows (#2043 review).
    [
      'a linearized PDF cut off part way',
      'statement-linearized-cut.pdf',
      fixtureBytes('statement-linearized-cut.pdf'),
    ],
    [
      'a linearized, packed PDF cut off part way',
      'statement-linearized-packed-cut.pdf',
      fixtureBytes('statement-linearized-packed-cut.pdf'),
    ],
    // Cut just after the first page's %%EOF: it ends like a whole file, but before its main
    // cross-reference table (/T). pdfminer read no page of it, the slow way to an empty statement.
    [
      'a linearized PDF cut after its first page',
      'statement-linearized-first-page.pdf',
      fixtureBytes('statement-linearized-first-page.pdf'),
    ],
    // A one-page statement with three pages added as an update, cut at 50 %: pdfminer read the
    // first page alone, a statement with a quarter of its rows.
    [
      'a PDF cut inside an update added to it',
      'statement-update-cut.pdf',
      fixtureBytes('statement-update-cut.pdf'),
    ],
    // Whole at both ends, so it ends like a whole file: PDFium would rebuild it from what is left.
    [
      'a PDF that lost bytes in the middle',
      'statement-hole-in-middle.pdf',
      fixtureBytes('statement-hole-in-middle.pdf'),
    ],
    [
      'a PDF whose line endings were converted',
      'statement-crlf-endings.pdf',
      fixtureBytes('statement-crlf-endings.pdf'),
    ],
  ])('files %s as damaged within seconds, with no transaction and no period', async (_, name, bytes) => {
    const statement = await seed(name, bytes());

    const started = Date.now();
    const outcome = await processing.processStatement(statement.id).catch(error => error);
    expect(Date.now() - started).toBeLessThan(FAST_MS);
    // Final: the queue gives up on it instead of reading it again.
    expect(outcome).toBeInstanceOf(StatementRejected);

    const saved = await stored(statement.id);
    expect(saved.status).toBe(StatementStatus.ERROR);
    expect(saved.errorMessage).toBe(DAMAGED_MESSAGE);
    expect(saved.parsingDetails?.fileDamaged).toBe(true);
    expect(saved.parsingDetails?.passwordRequired).toBeUndefined();
    // Stopped before the bank was looked for: no parser and no OCR ever read it.
    expect(saved.parsingDetails?.detectedBank).toBeUndefined();
    expect(saved.parsingDetails?.parserUsed).toBeUndefined();
    expect(saved.statementDateFrom).toBeNull();
    expect(saved.statementDateTo).toBeNull();
    expect(saved.totalTransactions).toBe(0);
    expect(await rowsOf(statement.id)).toHaveLength(0);
  });

  // pdfminer cannot find these files' structure; PDFium, like PDF viewers, opens them whole.
  it.each([
    ['its startxref offset is 7 bytes off', 'statement-xref-stream-shifted.pdf'],
    ['it has no startxref at all', 'statement-no-startxref.pdf'],
  ])('reads a whole PDF in full when %s, never as damaged', async (_, fixture) => {
    const text = await extractTextLayerFromPdf(path.join(FIXTURES, fixture));
    expect(text).toBe(await extractTextLayerFromPdf(WHOLE));
    expect(text).toContain('ACME Store - Wireless Buds');

    // And as a statement: read like the whole file, both rows in it.
    const statement = await seed(fixture, fs.readFileSync(path.join(FIXTURES, fixture)));
    const read = await processing.processStatement(statement.id);
    expect(read.status).not.toBe(StatementStatus.ERROR);
    expect(read.parsingDetails?.fileDamaged).toBeUndefined();
    const rows = await rowsOf(statement.id);
    expect(rows.map(row => row.counterpartyName).join(' | ')).toContain('ACME Store');
    expect(rows).toHaveLength(2);
  });

  // Saved again, a linearized file keeps its old dictionary, whose /T is past the new file's end.
  it('reads a whole PDF in full when it kept an old linearization dictionary', async () => {
    const file = path.join(FIXTURES, 'statement-stale-linearized-dict.pdf');
    expect(await extractTextLayerFromPdf(file)).toContain('ACME Store - Wireless Buds');
  });

  // Whole files that end unlike most: none of them is cut.
  it('reads a whole PDF in full when a download page follows its %%EOF', async () => {
    const file = path.join(FIXTURES, 'statement-html-after-eof.pdf');
    expect(await extractTextLayerFromPdf(file)).toBe(await extractTextLayerFromPdf(WHOLE));
  });

  // Words a PDF uses, after %%EOF but in no object of a PDF: none of them is a later part cut short.
  it.each([
    ['a comment that names an object', '\n% 1 0 obj\n'],
    ['a script that sets endobj', '\n<script>r.endobj=1</script>\n'],
    ['its startxref said again', '\nstartxref\n1732\n'],
  ])('reads a whole PDF in full when %s follows its end marker', async (_, tail) => {
    const file = await scratch(Buffer.concat([fs.readFileSync(WHOLE), Buffer.from(tail)]));
    expect(await extractTextLayerFromPdf(file)).toBe(await extractTextLayerFromPdf(WHOLE));
  });

  it('reads all pages of an updated PDF that lacks only its final %%EOF', async () => {
    // The one-page statement with three pages added as an update, its last line (%%EOF) gone:
    // what follows the first part's %%EOF ends with that update's `startxref <offset>`.
    const file = path.join(FIXTURES, 'statement-update-no-final-eof.pdf');
    const text = await extractTextLayerFromPdf(file);
    expect(text.split('ACME Store - Wireless Buds')).toHaveLength(5);
  });

  it('files an update cut inside its startxref offset as damaged, not as lacking only %%EOF', async () => {
    // The same file cut 2 digits into "4790": the offset left ("47") leads to no table.
    const whole = fs.readFileSync(path.join(FIXTURES, 'statement-update-no-final-eof.pdf'));
    const file = await scratch(whole.subarray(0, whole.toString('latin1').trimEnd().length - 2));
    expect(runScript(file).status).toBe(11);
  });

  // Long runs after %%EOF that a careless pattern backtracks on. The scan of how the file ends
  // stays linear: 10 MB in a second or two, never a parser slot held for hours. (pdfminer itself
  // takes several seconds on a 10 MB line of junk, as it did before this check existed.)
  const TAILS: [string, (megabytes: number) => string][] = [
    ['digits', megabytes => '7'.repeat(megabytes * 1_000_000)],
    ['spaces', megabytes => ' '.repeat(megabytes * 1_000_000)],
    ['"0 " pairs', megabytes => '0 '.repeat(megabytes * 500_000)],
    ['"0 0 ob" runs', megabytes => '0 0 ob '.repeat(megabytes * 140_000)],
    ['commented objects', megabytes => '%1 0 obj\n'.repeat(megabytes * 110_000)],
  ];

  // Budget for the scan alone: 15 s. It takes 0.3–1.6 s on an idle machine and was seen at 4.2 s
  // on a busy one; the backtracking pattern it replaced needed hours, so 15 s still tells them apart.
  const SCAN_BUDGET_SECONDS = 15;

  it.each(TAILS)('scans 10 MB of %s after the end marker within seconds', async (_, tail) => {
    const file = await scratch(`%PDF-1.4\n%%EOF\n${tail(10)}`);
    const code = [
      'import importlib.util, pathlib, time',
      `spec = importlib.util.spec_from_file_location("parser", ${JSON.stringify(resolveScriptPath())})`,
      'parser = importlib.util.module_from_spec(spec)',
      'spec.loader.exec_module(parser)',
      'started = time.monotonic()',
      `print(parser.ending(pathlib.Path(${JSON.stringify(file)})), time.monotonic() - started)`,
    ].join('\n');
    const run = spawnSync(resolvePythonExecutable(), ['-c', code], { encoding: 'utf8', timeout: 120_000 });
    const [ending, seconds] = run.stdout.trim().split(' ');
    expect(ending).toBe('whole');
    expect(Number(seconds)).toBeLessThan(SCAN_BUDGET_SECONDS);
  });

  it.each(TAILS)('answers within seconds when 1 MB of %s follow the end marker', async (_, tail) => {
    const file = await scratch(`%PDF-1.4\n%%EOF\n${tail(1)}`);
    const started = Date.now();
    const run = runScript(file);
    expect(Date.now() - started).toBeLessThan(FAST_MS);
    // A header and an end marker with no object between: PDFium refuses it.
    expect(run.status).toBe(12);
  });

  // Small files made to be slow for the check of the cross-reference offsets: each would take
  // minutes or never end if every `xref` were tried, or a stream's ranges believed.
  it.each([
    [
      'a long line of `xref` words before an empty trailer',
      () => `%PDF-1.4\n${'xref '.repeat(40_000)}\ntrailer\n<<>>\n%%EOF\n`,
      12,
    ],
    ['many empty tables', () => `%PDF-1.4\n${'xref\ntrailer\n'.repeat(15_000)}%%EOF\n`, 12],
    [
      'a stream that claims a billion entries',
      () =>
        '%PDF-1.5\n1 0 obj\n<< /Type /XRef /Size 1 /W [1 2 1] /Index [0 1000000000] /Length 0 >>\nstream\n\nendstream\nendobj\n%%EOF\n',
      11,
    ],
  ])('answers within seconds for %s', async (_, bytes, status) => {
    const file = await scratch(bytes());
    const started = Date.now();
    const run = runScript(file);
    expect(Date.now() - started).toBeLessThan(FAST_MS);
    expect(run.status).toBe(status);
  });

  it.each([
    // Saved again with a stale /L, 500 bytes more than the file: pdfminer reads it as any other.
    ['its length (/L) is too large', 'statement-linearized-stale-length.pdf'],
    // Its startxref line lost, so 14 bytes short of its /L: read through PDFium's copy.
    ['it is packed and has no startxref', 'statement-linearized-packed-no-startxref.pdf'],
  ])('reads a whole linearized PDF in full when %s, never as damaged', async (_, fixture) => {
    const text = await extractTextLayerFromPdf(path.join(FIXTURES, fixture));
    expect(text.split('ACME Store - Wireless Buds')).toHaveLength(4);

    const statement = await seed(fixture, fixtureBytes(fixture)());
    const read = await processing.processStatement(statement.id);
    expect(read.status).not.toBe(StatementStatus.ERROR);
    expect(read.parsingDetails?.fileDamaged).toBeUndefined();
    expect(await rowsOf(statement.id)).toHaveLength(6);
  });

  it('keeps a failure on the server a failure on the server: never blamed on the file', async () => {
    // A security handler pdfminer does not know: exit 1, as a missing package or a bug would be.
    const file = path.join(FIXTURES, 'statement-unknown-security.pdf');
    const error = await extractTextFromPdf(file).catch(caught => caught);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(PdfDamagedError);
    expect(error).not.toBeInstanceOf(PdfUnreadableError);
    expect(error).not.toBeInstanceOf(PdfPasswordRequiredError);

    // Before detection it is left to the parser's own ways, with no reason set for the user.
    const parsingDetails = {};
    const logged: string[] = [];
    await expect(
      pdfTextBeforeDetection(file, parsingDetails, (_, message) => logged.push(message)),
    ).resolves.toBeUndefined();
    expect(parsingDetails).toEqual({});
    expect(logged.join('\n')).toContain('PDF text extraction failed before detection');
  });

  it('files a whole PDF nothing here opens as unreadable, not damaged, within seconds', async () => {
    // Owner-locked, packed, startxref 7 bytes off: pdfminer and PDFium give up; poppler 26 opens it.
    const name = 'statement-owner-locked-xref-shifted.pdf';
    await expect(extractTextFromPdf(path.join(FIXTURES, name))).rejects.toBeInstanceOf(
      PdfUnreadableError,
    );
    const statement = await seed(name, fixtureBytes(name)());

    const started = Date.now();
    const outcome = await processing.processStatement(statement.id).catch(error => error);
    expect(Date.now() - started).toBeLessThan(FAST_MS);
    expect(outcome).toBeInstanceOf(StatementRejected);

    const saved = await stored(statement.id);
    expect(saved.status).toBe(StatementStatus.ERROR);
    expect(saved.errorMessage).toBe("This PDF can't be read here");
    expect(saved.parsingDetails?.fileUnreadable).toBe(true);
    expect(saved.parsingDetails?.fileDamaged).toBeUndefined();
    expect(saved.parsingDetails?.detectedBank).toBeUndefined();
    expect(saved.statementDateFrom).toBeNull();
    expect(await rowsOf(statement.id)).toHaveLength(0);
  });

  it('reads a locked PDF with a broken startxref as locked, not damaged', async () => {
    await expect(
      extractTextFromPdf(path.join(FIXTURES, 'statement-locked-xref-shifted.pdf')),
    ).rejects.toBeInstanceOf(PdfPasswordRequiredError);
  });

  // Whole files locked in a way pdfminer does not know: a server failure (1), never damaged or locked.
  it.each([
    ['a security handler', 'statement-unknown-security.pdf', 'Unknown filter'],
    ['a crypt method', 'statement-unknown-crypt.pdf', 'Unknown crypt filter method'],
  ])('reads a PDF with %s pdfminer does not know as a server failure', (_, fixture, said) => {
    const run = runScript(path.join(FIXTURES, fixture));
    expect(run.stderr).toContain(said);
    expect(run.status).toBe(1);
  });

  describe('a failure while pdfminer repairs a cross-reference table', () => {
    // pdfminer rebuilds this file's table itself: whole, it reads in full.
    const REPAIRED = path.join(FIXTURES, 'statement-xref-table-shifted.pdf');
    const faultInRepair = (error: string) =>
      [
        'import pdfminer.pdfdocument as document',
        'def load(self, parser):',
        `    raise ${error}`,
        'document.PDFXRefFallback.load = load',
      ].join('\n');

    it('reads the file in full without a fault', () => {
      const run = runScript(REPAIRED);
      expect(run.status).toBe(0);
      expect(JSON.parse(run.stdout).text).toContain('ACME Store - Wireless Buds');
    });

    it.each(['MemoryError()', 'RecursionError()', "KeyError('Root')"])(
      'is a server failure, not a damaged file: %s',
      error => {
        const run = runScript(REPAIRED, faultInRepair(error));
        expect(run.stderr).not.toContain('PDF is damaged');
        expect(run.status).toBe(1);
      },
    );
  });

  it('tells the statements list and the user the file is damaged', async () => {
    const statement = await seed('statement-cut-off.pdf', fs.readFileSync(TRUNCATED));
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
        title: 'Statement file is damaged',
        message:
          "\"statement-cut-off.pdf\" is damaged and can't be read. Download it again from your bank",
      },
    ]);

    const list = await request(app.getHttpServer())
      .get('/statements')
      .set('Authorization', `Bearer ${owner.token}`)
      .set('x-workspace-id', owner.workspaceId)
      .expect(200);
    const item = list.body.data.find((row: { id: string }) => row.id === statement.id);
    expect(item).toMatchObject({ status: 'error', parsingDetails: { fileDamaged: true } });
  });
});
