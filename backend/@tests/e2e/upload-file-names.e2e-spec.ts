import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import { getQueueToken } from '@nestjs/bullmq';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import type { Queue } from 'bullmq';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { RepairLatin1FileNames1796255100000 } from '../../src/migrations/1796255100000-RepairLatin1FileNames';
import { StatementParsingProcessor } from '../../src/modules/parsing/queue/statement-parsing.processor';
import { STATEMENT_PARSING_QUEUE } from '../../src/modules/parsing/queue/statement-parsing.queue';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/** A 1×1 PNG: real signature bytes, so the sniffing accepts it. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
/** A PDF by its first bytes; the rest tells uploads apart, so none is a duplicate. */
const pdf = () => Buffer.from(`%PDF-1.4\n${randomUUID()}`);

/** The name as an upload form stored it before #1799: its UTF-8 bytes read as latin1. */
const asLatin1 = (name: string) => Buffer.from(name, 'utf8').toString('latin1');

/**
 * A file name outside ASCII, sent as browsers and curl send it (raw UTF-8 in
 * the multipart header), comes back exactly as written and is found by search.
 */
describe('Upload file names outside ASCII (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let account: E2eAccount;
  const email = `upload-file-names-${Date.now()}@example.com`;
  const written: string[] = [];
  const uploaded: string[] = [];

  const server = () => app.getHttpServer();
  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', account.workspaceId);
  const uploadStatement = async (name: string): Promise<{ id: string; fileName: string }> => {
    const res = await as(request(server()).post('/statements/upload'))
      .attach('files', pdf(), { filename: name, contentType: 'application/pdf' })
      .expect(201);
    uploaded.push(res.body.data[0].id);
    return res.body.data[0];
  };
  const uploadReceipt = async (name: string) => {
    const res = await as(request(server()).post('/receipts/upload'))
      .attach('files', PNG, { filename: name, contentType: 'image/png' })
      .expect(201);
    const receipt = res.body.receipts[0];
    const [row] = await dataSource.query('SELECT attachment_paths FROM receipts WHERE id = $1', [
      receipt.id,
    ]);
    written.push(...(row?.attachment_paths ?? []));
    return receipt;
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    account = await registerAccount(app, email, 'Member One');
  });

  afterAll(async () => {
    // A parse still running would write rows for the user the cleanup deletes;
    // closing the worker waits for the parse of every PDF uploaded here.
    await app?.get(StatementParsingProcessor).worker.close();
    for (const file of written) fs.rmSync(file, { force: true });
    if (dataSource) {
      const [user] = await dataSource.query('SELECT id FROM users WHERE email = $1', [email]);
      if (user) {
        await dataSource.query('DELETE FROM receipts WHERE user_id = $1', [user.id]);
        await dataSource.query(
          `DELETE FROM audit_events WHERE workspace_id = $1 AND meta ->> 'backfill' IS NOT NULL`,
          [account.workspaceId],
        );
      }
      await deleteUserByEmail(dataSource, email);
    }
    await app?.close();
  }, 180_000);

  it('keeps a statement name as written and finds it by search', async () => {
    const name = 'Café receipt Ünïcode 🧾.pdf';
    const statement = await uploadStatement(name);

    expect(statement.fileName).toBe(name);
    const [row] = await dataSource.query('SELECT file_name FROM statements WHERE id = $1', [
      statement.id,
    ]);
    expect(row.file_name).toBe(name);

    const found = await as(request(server()).get('/search').query({ q: 'Café' })).expect(200);
    expect(found.body.results).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: 'statement', title: name })]),
    );
    const recent = await as(request(server()).get('/search/recent')).expect(200);
    expect(recent.body.results).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: statement.id, title: name })]),
    );
  });

  // Passed before the fix too (normalizeFilename already read Cyrillic back): a guard, not the proof.
  it('keeps a Cyrillic statement name as written', async () => {
    const name = 'Квитанция ACME.pdf';
    const statement = await uploadStatement(name);

    expect(statement.fileName).toBe(name);
    const found = await as(request(server()).get('/search').query({ q: 'Квитанция' })).expect(200);
    expect(found.body.results.map((result: { title: string }) => result.title)).toContain(name);
  });

  it('keeps a receipt file name as written, in the download too', async () => {
    const name = 'Café receipt №7.png';
    const receipt = await uploadReceipt(name);

    expect(receipt.subject).toBe(name);
    expect(receipt.metadata.attachments[0].filename).toBe(name);
    const file = await as(request(server()).get(`/receipts/${receipt.id}/file`)).expect(200);
    expect(file.headers['content-disposition']).toContain(
      `filename*=UTF-8''${encodeURIComponent(name)}`,
    );
  });

  it('drops bidirectional overrides from statement and receipt names', async () => {
    const statement = await uploadStatement('x\u202Egpj.exe.pdf');
    expect(statement.fileName).toBe('xgpj.exe.pdf');
    const [row] = await dataSource.query('SELECT file_name FROM statements WHERE id = $1', [
      statement.id,
    ]);
    expect(row.file_name).toBe('xgpj.exe.pdf');

    const receipt = await uploadReceipt('y\u202Egnp.exe.png');
    expect(receipt.subject).toBe('ygnp.exe.png');
    expect(receipt.metadata.attachments[0].filename).toBe('ygnp.exe.png');
  });

  it('keeps a line break out of a statement name', async () => {
    // Sent by hand: multer decodes "%0d%0a" in a plain filename into a real CR LF.
    const boundary = 'ExampleBoundary';
    const body = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="files"; ` +
          'filename="a%0d%0aSet-Cookie: x=1.pdf"\r\nContent-Type: application/pdf\r\n\r\n',
      ),
      pdf(),
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const res = await as(request(server()).post('/statements/upload'))
      .set('Content-Type', `multipart/form-data; boundary=${boundary}`)
      .send(body)
      .expect(201);

    const [row] = await dataSource.query('SELECT file_name FROM statements WHERE id = $1', [
      res.body.data[0].id,
    ]);
    expect(row.file_name).toBe('a__Set-Cookie: x=1.pdf');
  });

  describe('the repair of names stored before the fix', () => {
    // The parse worker saves the statement it loaded, name and all: a parse still
    // running when a test sets a name below would put the upload's name back.
    // Pausing waits for the running parses and starts no new one.
    beforeAll(async () => {
      await app.get(StatementParsingProcessor).worker.pause();
    });
    // The parses queued meanwhile would outlive the cleanup: they go, then parsing resumes.
    afterAll(async () => {
      const queue = app.get<Queue>(getQueueToken(STATEMENT_PARSING_QUEUE));
      await Promise.all(uploaded.map(id => queue.remove(id)));
      app.get(StatementParsingProcessor).worker.resume();
    });

    const migration = new RepairLatin1FileNames1796255100000();
    const run = async (step: 'up' | 'down') => {
      const runner = dataSource.createQueryRunner();
      try {
        await migration[step](runner);
      } finally {
        await runner.release();
      }
    };
    const fileName = async (id: string) =>
      (await dataSource.query('SELECT file_name FROM statements WHERE id = $1', [id]))[0].file_name;
    const receiptRow = async (id: string) =>
      (
        await dataSource.query(
          `SELECT subject, metadata #>> '{attachments,0,filename}' AS file_name FROM receipts WHERE id = $1`,
          [id],
        )
      )[0];

    it('mends only a name that reads back as UTF-8, and down puts it back', async () => {
      const meant = 'Café receipt Ünïcode 🧾.pdf';
      const garbled = await uploadStatement('garbled.pdf');
      await dataSource.query('UPDATE statements SET file_name = $2 WHERE id = $1', [
        garbled.id,
        asLatin1(meant),
      ]);
      // Garbled in languages whose letters land past Latin Extended-A, or in
      // decomposed form: a C1 character in the stored name gives them away.
      const meantNames = [
        'Түбіртек Қазақстан.png',
        'Chitanță.pdf',
        'Factură și bon.pdf',
        'Hóa đơn tiền điện.pdf',
        'Qəbz Bakı.pdf',
        'Café.pdf'.normalize('NFD'),
        'März.pdf'.normalize('NFD'),
        'Paragon Łódź.pdf',
        'קבלה.pdf',
        '領収書.pdf',
      ];
      const mended: string[] = [];
      for (const name of meantNames) {
        const statement = await uploadStatement(`meant-${mended.length}.pdf`);
        await dataSource.query('UPDATE statements SET file_name = $2 WHERE id = $1', [
          statement.id,
          asLatin1(name),
        ]);
        mended.push(statement.id);
      }
      // Right as they are: a name with "é" alone, and one past latin1 altogether.
      const plain = await uploadStatement('Résumé ACME.pdf');
      const cyrillic = await uploadStatement('Счёт ACME.pdf');
      // Stored right, and their bytes are valid UTF-8 too, but hold no C1
      // character: what they read as is no name ("ɠ", "ɮ", "ѷ", "鮠", "頣"), so
      // they stay. "Ä°" reads as "İ" and is mended: a false reading the rule
      // still lets through, like "Å°" -> "Ű" and "Ð°" -> "а".
      const stayNames = [
        'RELEVÉ\u00a0MARS.pdf',
        'ROSÉ® label.pdf',
        'Ñ·.pdf',
        'Café®\u00a0menu.pdf',
        'Acmé®\u00a02026.pdf',
        'Payé\u00a0£20.pdf',
      ];
      const stay: string[] = [];
      for (const name of [...stayNames, 'Ä° invoice.pdf']) {
        const statement = await uploadStatement(`stored-${stay.length}.pdf`);
        await dataSource.query('UPDATE statements SET file_name = $2 WHERE id = $1', [
          statement.id,
          name,
        ]);
        stay.push(statement.id);
      }
      const dotted = stay.pop() as string;

      const named = await uploadReceipt('named.png');
      const renamed = await uploadReceipt('renamed.png');
      const receiptName = 'Café receipt.png';
      await dataSource.query(
        `UPDATE receipts
            SET metadata = jsonb_set(metadata, '{attachments,0,filename}', to_jsonb($2::text)),
                subject = CASE WHEN id = $1 THEN $2 ELSE 'Lunch with Member One' END
          WHERE id IN ($1, $3)`,
        [named.id, asLatin1(receiptName), renamed.id],
      );

      await run('up');

      expect(await fileName(garbled.id)).toBe(meant);
      for (const [index, id] of mended.entries()) {
        expect(await fileName(id)).toBe(meantNames[index]);
      }
      expect(await fileName(plain.id)).toBe('Résumé ACME.pdf');
      expect(await fileName(cyrillic.id)).toBe('Счёт ACME.pdf');
      for (const [index, id] of stay.entries()) {
        expect(await fileName(id)).toBe(stayNames[index]);
      }
      expect(await fileName(dotted)).toBe('İ invoice.pdf');
      expect(await receiptRow(named.id)).toEqual({ subject: receiptName, file_name: receiptName });
      expect(await receiptRow(renamed.id)).toEqual({
        subject: 'Lunch with Member One',
        file_name: receiptName,
      });
      const found = await as(request(server()).get('/search').query({ q: 'Ünïcode' })).expect(200);
      expect(found.body.results.map((result: { id: string }) => result.id)).toContain(garbled.id);

      // A second run finds nothing left to mend.
      await run('up');
      const [{ count }] = await dataSource.query(
        `SELECT count(*)::int AS count FROM audit_events
          WHERE workspace_id = $1 AND meta ->> 'backfill' = $2`,
        [account.workspaceId, migration.name],
      );
      // The Café statement, the "İ" one, two receipts, and every name above.
      expect(count).toBe(4 + meantNames.length);

      // Renamed by its owner after the repair: down leaves the new name alone.
      await dataSource.query('UPDATE statements SET file_name = $2 WHERE id = $1', [
        dotted,
        'Invoice ACME.pdf',
      ]);
      const otherAudit = async () =>
        (
          await dataSource.query(
            `SELECT count(*)::int AS count FROM audit_events
              WHERE workspace_id = $1 AND meta ->> 'backfill' IS DISTINCT FROM $2`,
            [account.workspaceId, migration.name],
          )
        )[0].count;
      const othersBefore = await otherAudit();

      await run('down');

      expect(await fileName(dotted)).toBe('Invoice ACME.pdf');
      const [{ left }] = await dataSource.query(
        `SELECT count(*)::int AS left FROM audit_events
          WHERE workspace_id = $1 AND meta ->> 'backfill' = $2`,
        [account.workspaceId, migration.name],
      );
      expect(left).toBe(0);
      expect(await otherAudit()).toBe(othersBefore);
      expect(await fileName(garbled.id)).toBe(asLatin1(meant));
      for (const [index, id] of mended.entries()) {
        expect(await fileName(id)).toBe(asLatin1(meantNames[index]));
      }
      expect(await fileName(plain.id)).toBe('Résumé ACME.pdf');
      expect(await receiptRow(named.id)).toEqual({
        subject: asLatin1(receiptName),
        file_name: asLatin1(receiptName),
      });
      expect(await receiptRow(renamed.id)).toEqual({
        subject: 'Lunch with Member One',
        file_name: asLatin1(receiptName),
      });
    });
  });
});
