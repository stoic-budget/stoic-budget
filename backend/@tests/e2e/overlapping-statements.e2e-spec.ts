vi.mock('franc', () => ({
  franc: () => 'und',
}));

import { getQueueToken } from '@nestjs/bullmq';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import type { Queue } from 'bullmq';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { STATEMENT_PARSING_QUEUE } from '../../src/modules/parsing/queue/statement-parsing.queue';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

type Line = { date: string; amount: string; name: string; fitid?: string };

const BUDS = { amount: '-45.00', name: 'ACME Store - Wireless Buds' };
const TAXI = { amount: '-12.40', fitid: 'TX-0002' };

const ofx = (end: string, lines: Line[], account = 'OVERLAP1') => `OFXHEADER:100
DATA:OFXSGML
<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS>
<CURDEF>EUR
<BANKACCTFROM><ACCTID>${account}</BANKACCTFROM>
<BANKTRANLIST><DTSTART>20260301<DTEND>${end}
${lines
  .map(
    line =>
      `<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>${line.date}<TRNAMT>${line.amount}${line.fitid ? `<FITID>${line.fitid}` : ''}<NAME>${line.name}</STMTTRN>`,
  )
  .join('\n')}
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

type Row = {
  id: string;
  counterparty_name: string;
  is_duplicate: boolean;
  duplicate_of_id: string | null;
  duplicate_confidence: string | null;
};

/**
 * Two exports of the same days, worded differently: the second one's rows
 * that look like the first one's wait in Review's duplicates, with how sure
 * we are; the bank's own reference settles it.
 */
describe('Overlapping statements worded differently (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let parsingQueue: Queue;
  const email = `overlapping-statements-${Date.now()}@example.com`;
  let owner: E2eAccount;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    parsingQueue = moduleFixture.get(getQueueToken(STATEMENT_PARSING_QUEUE));
    owner = await registerAccount(app, email, 'Overlap Owner');
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  let uploads = 0;
  async function upload(file: string): Promise<Row[]> {
    return rowsOf(await send(file));
  }
  async function send(file: string): Promise<string> {
    const uploaded = await as(request(server()).post('/statements'))
      .attach('file', Buffer.from(file, 'utf-8'), {
        filename: `overlap-${++uploads}.ofx`,
        contentType: 'application/octet-stream',
      })
      .expect(201);
    const id = uploaded.body.id as string;
    for (let attempt = 0; attempt < 60; attempt += 1) {
      const [row]: Array<{ status: string }> = await dataSource.query(
        'SELECT status FROM statements WHERE id = $1',
        [id],
      );
      const job = await parsingQueue.getJobState(id);
      if (
        ['completed', 'needs_review', 'error'].includes(row.status) &&
        ['completed', 'failed', 'unknown'].includes(job)
      ) {
        break;
      }
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    return id;
  }
  function rowsOf(id: string): Promise<Row[]> {
    return dataSource.query(
      `SELECT id, counterparty_name, is_duplicate, duplicate_of_id, duplicate_confidence
       FROM transactions WHERE statement_id = $1 ORDER BY transaction_date, id`,
      [id],
    );
  }

  let first: Row[];
  let second: Row[];
  const byName = (rows: Row[], start: string) =>
    rows.find(row => row.counterparty_name.toUpperCase().startsWith(start)) as Row;

  it('flags the look-alikes of the second export, each against its original', async () => {
    first = await upload(
      ofx('20260315', [
        { date: '20260310', ...BUDS },
        { date: '20260312', name: 'Northwind Taxi', ...TAXI },
        { date: '20260313', amount: '-8.00', name: 'Contoso Bakery' },
      ]),
    );
    second = await upload(
      ofx('20260316', [
        { date: '20260311', amount: BUDS.amount, name: 'ACME STORE WIRELESS BUDS' },
        { date: '20260312', name: 'NORTHWIND TAXI 4471', ...TAXI },
        { date: '20260313', amount: '-8.00', name: 'Fabrikam Books' },
      ]),
    );

    expect(first.every(row => !row.is_duplicate)).toBe(true);

    // Same amount, a day apart, worded differently: a doubtful duplicate.
    const buds = byName(second, 'ACME');
    expect(buds).toMatchObject({ is_duplicate: true, duplicate_of_id: byName(first, 'ACME').id });
    expect(Number(buds.duplicate_confidence)).toBeGreaterThanOrEqual(0.85);
    expect(Number(buds.duplicate_confidence)).toBeLessThan(0.95);

    // The bank's reference is the same: a sure duplicate however it is worded.
    const taxi = byName(second, 'NORTHWIND');
    expect(taxi).toMatchObject({ is_duplicate: true, duplicate_of_id: byName(first, 'NORTHWIND').id });
    expect(Number(taxi.duplicate_confidence)).toBe(1);

    // Same day and amount, another shop: two payments.
    expect(byName(second, 'FABRIKAM').is_duplicate).toBe(false);
  });

  it('leaves the older rows as they were', async () => {
    const again: Array<{ is_duplicate: boolean }> = await dataSource.query(
      'SELECT is_duplicate FROM transactions WHERE id = ANY($1)',
      [first.map(row => row.id)],
    );
    expect(again.every(row => !row.is_duplicate)).toBe(true);
  });

  it('lists them in Review, and "keep both" makes a row an ordinary one', async () => {
    const listed = await as(request(server()).get('/review-inbox?kind=duplicate')).expect(200);
    const ids = (listed.body.data?.items ?? listed.body.items ?? []).map(
      (item: { id: string }) => item.id,
    );
    const buds = byName(second, 'ACME');
    expect(ids).toEqual(expect.arrayContaining([buds.id, byName(second, 'NORTHWIND').id]));

    await as(request(server()).post(`/review-inbox/duplicates/${buds.id}/resolve`))
      .send({ decision: 'keep' })
      .expect(200);
    const [kept]: Row[] = await dataSource.query(
      'SELECT id, counterparty_name, is_duplicate, duplicate_of_id, duplicate_confidence FROM transactions WHERE id = $1',
      [buds.id],
    );
    expect(kept).toMatchObject({ is_duplicate: false, duplicate_of_id: null });
  });

  it('two overlapping exports read at once leave exactly one copy of each payment counted', async () => {
    const line = (name: string, date: string) => [{ date, amount: '-61.00', name }];
    const [a, b] = await Promise.all([
      send(ofx('20260415', line('Contoso Garden - Seeds', '20260410'), 'OVERLAP2')),
      send(ofx('20260416', line('CONTOSO GARDEN SEEDS', '20260411'), 'OVERLAP2')),
    ]);
    const rows = [...(await rowsOf(a)), ...(await rowsOf(b))];

    expect(rows).toHaveLength(2);
    expect(rows.filter(row => !row.is_duplicate)).toHaveLength(1);
  });
});
