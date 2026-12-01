vi.mock('franc', () => ({
  franc: () => 'und',
}));

import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { StatementParsingQueue } from '../../src/modules/parsing/queue/statement-parsing.queue';
import { StatementProcessingService } from '../../src/modules/parsing/services/statement-processing.service';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * A three-decimal currency's amounts are read, stored and answered to the
 * fils: import → database → API. Two- and zero-decimal accounts read their
 * grouping as before (#1139).
 */
describe('Three-decimal currencies end to end (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `three-decimals-${Date.now()}@example.com`;
  let owner: E2eAccount;
  let uploads = 0;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();
  const walletIn = async (currency: string) =>
    (
      await as(request(server()).post('/wallets'))
        .send({ name: `${currency} account`, currency })
        .expect(201)
    ).body.id as string;
  const upload = async (walletId: string, lines: string[]) => {
    // A payee of its own per upload: the same file twice is refused as a repeat.
    const file = lines.join('\n').replaceAll('ACME Store', `ACME Store ${uploads}`);
    const { body } = await as(request(server()).post('/statements/upload'))
      .attach('files', Buffer.from(file), {
        filename: `export-${uploads++}.csv`,
        contentType: 'text/csv',
      })
      .field('walletId', walletId)
      .expect(201);
    return body.data[0].id as string;
  };
  /** The rows the API answers for a statement, in file order. */
  const rowsOf = async (statementId: string) => {
    const { body } = await as(request(server()).get('/transactions?limit=100')).expect(200);
    return (body.data as { statementId: string; debit: string | null; credit: string | null; transactionDate: string }[])
      .filter(row => row.statementId === statementId)
      .sort((a, b) => a.transactionDate.localeCompare(b.transactionDate))
      .map(row => [row.debit, row.credit]);
  };
  const lines = ['Date,Payee,Amount', '02.03.2026,ACME Store,-12.345', '03.03.2026,Member One,1.500'];

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    // Parsed inside the upload, not by the queue's worker: no wait, no race.
    const processing = moduleFixture.get(StatementProcessingService);
    vi.spyOn(moduleFixture.get(StatementParsingQueue), 'enqueue').mockImplementation(async id => {
      await processing.processStatement(id);
    });
    owner = await registerAccount(app, email, 'Member One');
  });

  afterAll(async () => {
    if (dataSource) await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  it('keeps KWD fils from the file through the database to the API', async () => {
    const id = await upload(await walletIn('KWD'), lines);

    expect(await rowsOf(id)).toEqual([
      ['12.345', null],
      [null, '1.50'],
    ]);
    const stored = await dataSource.query(
      'SELECT debit::text, credit::text FROM transactions WHERE statement_id = $1 ORDER BY transaction_date',
      [id],
    );
    expect(stored).toEqual([
      { debit: '12.3450', credit: null },
      { debit: null, credit: '1.5000' },
    ]);
    const list = await as(request(server()).get('/statements?limit=100')).expect(200);
    const statement = list.body.data.find((row: { id: string }) => row.id === id);
    expect([statement.totalDebit, statement.totalCredit]).toEqual(['12.345', '1.50']);
  });

  it('reads EUR and USD grouping as before, answered to the cent', async () => {
    for (const currency of ['EUR', 'USD']) {
      const id = await upload(await walletIn(currency), lines);
      expect(await rowsOf(id)).toEqual([
        ['12345.00', null],
        [null, '1500.00'],
      ]);
    }
    const cents = await upload(await walletIn('EUR'), ['Date,Payee,Amount', '04.03.2026,ACME Store,-42.50']);
    expect(await rowsOf(cents)).toEqual([['42.50', null]]);
  });

  it('reads JPY in whole yen', async () => {
    const id = await upload(await walletIn('JPY'), ['Date,Payee,Amount', '05.03.2026,ACME Store,-1.500']);

    expect(await rowsOf(id)).toEqual([['1500.00', null]]);
  });

  it('answers payment candidates of a EUR bill as before: "42.50", not "42.5000"', async () => {
    const day = new Date();
    const date = [day.getDate(), day.getMonth() + 1].map(n => String(n).padStart(2, '0')).join('.');
    const id = await upload(await walletIn('EUR'), [
      'Date,Payee,Amount',
      `${date}.${day.getFullYear()},ACME Store,-42.50`,
    ]);
    await dataSource.query('UPDATE transactions SET is_verified = true WHERE statement_id = $1', [id]);
    const bill = await as(request(server()).post('/payables'))
      .send({ vendor: 'ACME Store', amount: 42.5, currency: 'EUR' })
      .expect(201);

    const { body } = await as(
      request(server()).get(`/payables/${bill.body.id}/payment-candidates`),
    ).expect(200);
    expect(body.map((row: { amount: string }) => row.amount)).toEqual(['42.50']);
  });

  it('splits a KWD row to the fils and puts it back together', async () => {
    const id = await upload(await walletIn('KWD'), ['Date,Payee,Amount', '06.03.2026,ACME Store,-12.345']);
    const [row] = (await as(request(server()).get('/transactions?limit=100')).expect(200)).body.data.filter(
      (one: { statementId: string }) => one.statementId === id,
    );

    const split = await as(request(server()).post(`/transactions/${row.id}/split`))
      .send({ parts: [{ amount: 5 }, { amount: 7.345 }] })
      .expect(200);
    expect(split.body.map((part: { amount: string }) => part.amount)).toEqual(['5.00', '7.345']);

    const merged = await as(request(server()).post(`/transactions/${row.id}/unsplit`)).expect(200);
    expect([merged.body.amount, merged.body.debit]).toEqual(['12.345', '12.345']);
  });
});
