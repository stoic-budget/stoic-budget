import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { getQueueToken } from '@nestjs/bullmq';
import type { TestingModule } from '@nestjs/testing';
import type { Queue } from 'bullmq';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { STATEMENT_PARSING_QUEUE } from '../../src/modules/parsing/queue/statement-parsing.queue';
import { StatementParsingProcessor } from '../../src/modules/parsing/queue/statement-parsing.processor';
import { StatementProcessingService } from '../../src/modules/parsing/services/statement-processing.service';
import { StatementSiblingsService } from '../../src/modules/parsing/services/statement-siblings.service';
import { deleteUserByEmail, type E2eAccount, e2eTestingModule, registerAccount } from './helpers/e2e-app';

/**
 * A statement moved to the trash while its parse runs stays in the trash, and
 * the rows the parse stores for it count nowhere, as the rows of any trashed
 * statement.
 */
describe('Trashing a statement while it is parsed (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let processing: StatementProcessingService;
  let owner: E2eAccount;
  const email = `trash-during-parse-${Date.now()}@example.com`;
  const uploaded: string[] = [];

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    processing = moduleFixture.get(StatementProcessingService);
    owner = await registerAccount(app, email, 'Member One');
    // The parse below runs here, where the test can step into it, not in the worker.
    await app.get(StatementParsingProcessor).worker.pause();
  });

  afterAll(async () => {
    const queue = app.get<Queue>(getQueueToken(STATEMENT_PARSING_QUEUE));
    await Promise.all(uploaded.map(id => queue.remove(id)));
    app.get(StatementParsingProcessor).worker.resume();
    if (dataSource) await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  const upload = async (rows?: string[]) => {
    const { body } = await as(request(server()).post('/statements/upload'))
      .attach(
        'files',
        Buffer.from(
          // Each upload its own month, so none is refused as the same file.
          [
            'Date,Description,Amount',
            ...(rows ?? [
              `07/0${uploaded.length + 1}/2026,ACME Market,-8.00`,
              `08/0${uploaded.length + 1}/2026,ACME Cafe,-3.50`,
            ]),
          ].join('\n'),
        ),
        { filename: `export-${uploaded.length}.csv`, contentType: 'text/csv' },
      )
      .expect(201);
    const id: string = body.data[0].id;
    uploaded.push(id);
    return id;
  };
  /** Runs the parse here, with the member trashing the statement at the named step of it. */
  const parseTrashingAt = async (id: string, step: 'ensureFileAvailable' | 'createTransactions') => {
    const internals = processing as unknown as Record<typeof step, (...args: unknown[]) => Promise<unknown>>;
    const original = internals[step].bind(processing);
    const trash = () => as(request(server()).post(`/statements/${id}/trash`)).expect(200);
    const spy = vi.spyOn(internals, step).mockImplementationOnce(async (...args) => {
      // Before the parse stores anything, or once its rows are stored.
      if (step === 'ensureFileAvailable') await trash();
      const result = await original(...args);
      if (step === 'createTransactions') await trash();
      return result;
    });
    await processing.processStatement(id);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  };
  const trashedAt = async (id: string) =>
    (await dataSource.query('SELECT deleted_at FROM statements WHERE id = $1', [id]))[0].deleted_at;
  const counted = async (id: string) =>
    (
      (await dataSource.query('SELECT is_duplicate FROM transactions WHERE statement_id = $1', [id])) as Array<{
        is_duplicate: boolean;
      }>
    ).map(row => !row.is_duplicate);

  it('keeps it in the trash when trashed before the parse stores anything, with its rows set aside', async () => {
    const id = await upload();
    await parseTrashingAt(id, 'ensureFileAvailable');

    expect(await trashedAt(id)).not.toBeNull();
    expect(await counted(id)).toEqual([false, false]);
  });

  it('keeps it in the trash when trashed after its rows are stored, and a restore counts them again', async () => {
    const id = await upload();
    await parseTrashingAt(id, 'createTransactions');

    expect(await trashedAt(id)).not.toBeNull();
    expect(await counted(id)).toEqual([false, false]);

    await as(request(server()).post(`/statements/${id}/restore`)).expect(201);
    expect(await trashedAt(id)).toBeNull();
    expect(await counted(id)).toEqual([true, true]);
  });

  it('flags, on restore, rows that repeat an earlier statement, as for any trashed import', async () => {
    const earlier = await upload(['10/05/2026,ACME Hardware,-21.00', '10/06/2026,ACME Books,-12.50']);
    await processing.processStatement(earlier);
    // The same days in a second export, the payees worded a little differently.
    const again = await upload(['10/05/2026,ACME Hardware Store,-21.00', '10/06/2026,ACME Books Online,-12.50']);
    await parseTrashingAt(again, 'ensureFileAvailable');
    await as(request(server()).post(`/statements/${again}/restore`)).expect(201);

    // Each payment counts once across both statements.
    expect([...(await counted(earlier)), ...(await counted(again))].filter(Boolean)).toHaveLength(2);
  });

  const countedAcross = async (...ids: string[]) =>
    (await Promise.all(ids.map(counted))).flat().filter(Boolean).length;
  const restore = (id: string) => as(request(server()).post(`/statements/${id}/restore`)).expect(201);

  it('flags them too when trashed once the rows are stored, before the look-alike pass', async () => {
    const earlier = await upload(['11/05/2026,ACME Florist,-17.00', '11/06/2026,ACME Bakery,-6.25']);
    await processing.processStatement(earlier);
    const again = await upload(['11/05/2026,ACME Florist Shop,-17.00', '11/06/2026,ACME Bakery Online,-6.25']);
    await parseTrashingAt(again, 'createTransactions');
    await restore(again);

    expect(await countedAcross(earlier, again)).toBe(2);
  });

  /** One leg of a transfer between the member's two accounts. */
  const uploadLeg = async (account: string, amount: string, date: string) => {
    const { body } = await as(request(server()).post('/statements/upload'))
      .attach(
        'files',
        Buffer.from(`OFXHEADER:100
DATA:OFXSGML
<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS>
<CURDEF>USD
<BANKACCTFROM><ACCTID>${account}</BANKACCTFROM>
<BANKTRANLIST><DTSTART>${date}<DTEND>${date}
<STMTTRN><TRNTYPE>${amount.startsWith('-') ? 'DEBIT' : 'CREDIT'}<DTPOSTED>${date}<TRNAMT>${amount}<FITID>${account}-${date}<NAME>Transfer</STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`),
        { filename: `leg-${uploaded.length}.ofx`, contentType: 'application/octet-stream' },
      )
      .expect(201);
    const id: string = body.data[0].id;
    uploaded.push(id);
    return id;
  };
  const pairedLegs = async (...ids: string[]) =>
    (
      await dataSource.query(
        'SELECT 1 FROM transactions WHERE statement_id = ANY($1::uuid[]) AND transfer_pair_id IS NOT NULL',
        [ids],
      )
    ).length;

  it.each([
    ['before its rows are stored', 'ensureFileAvailable', '20260302', '-620.00'],
    ['once its rows are stored', 'createTransactions', '20260402', '-730.00'],
  ] as const)('pairs a transfer on restore when trashed %s', async (_, step, date, amount) => {
    const outgoing = await uploadLeg(`10${date}`, amount, date);
    await processing.processStatement(outgoing);
    const incoming = await uploadLeg(`20${date}`, amount.slice(1), date);
    await parseTrashingAt(incoming, step);
    expect(await pairedLegs(outgoing, incoming)).toBe(0);
    await restore(incoming);

    expect(await pairedLegs(outgoing, incoming)).toBe(2);
  });

  it('finishes the import on a restore from the Storage page as well', async () => {
    const outgoing = await uploadLeg('30001', '-840.00', '20260502');
    await processing.processStatement(outgoing);
    const incoming = await uploadLeg('40001', '840.00', '20260502');
    await parseTrashingAt(incoming, 'createTransactions');
    await as(request(server()).post(`/storage/files/trash/bulk/restore`))
      .send({ statementIds: [incoming] })
      .expect(201);

    expect(await pairedLegs(outgoing, incoming)).toBe(2);
  });

  it("still imports the file's other accounts, as for a trash after the parse", async () => {
    const account = (name: string, amount: string) =>
      ['!Account', `N${name}`, 'TBank', '^', '!Type:Bank', 'D10/10/2026', `T${amount}`, 'PACME Market', '^'];
    const { body } = await as(request(server()).post('/statements/upload'))
      .attach(
        'files',
        Buffer.from([...account('Probe Checking', '-14.00'), ...account('Probe Savings', '-6.00')].join('\n')),
        { filename: 'accounts.qif', contentType: 'application/qif' },
      )
      .expect(201);
    const id: string = body.data[0].id;
    uploaded.push(id);

    await parseTrashingAt(id, 'ensureFileAvailable');
    const others = await app.get(StatementSiblingsService).importOtherAccounts(id);
    uploaded.push(...others.map(statement => statement.id));

    expect(others).toHaveLength(1);
  });
});
