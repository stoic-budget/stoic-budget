import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import AdmZip from 'adm-zip';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { resolveUploadsDir } from '../../src/common/utils/uploads.util';
import { DocumentArchiveService } from '../../src/modules/statements/document-archive.service';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * The receipts of subscriptions on Statements: the filter that finds them and
 * the ZIP that takes their files, with what neither may ever hand out.
 */
describe('Subscription documents (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = ['owner', 'partner', 'stranger'].map(
    name => `subscription-documents-${name}-${stamp}@example.com`,
  );
  let owner: E2eAccount;
  let partner: E2eAccount;
  let stranger: E2eAccount;
  let ownerMemberId: string;
  let categoryId: string;
  let subscriptionId: string;
  const written: string[] = [];
  let booked = 0;
  // An uploaded file is checked by its first bytes; the tests tell files apart by what follows.
  const PDF_HEADER = '%PDF-1.4\n';

  const server = () => app.getHttpServer();
  /** A call into the owner's workspace unless it names another. */
  const as = (account: E2eAccount, req: request.Test, workspaceId = owner.workspaceId) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', workspaceId);

  const insert = async (table: string, fields: Record<string, unknown>): Promise<string> => {
    const keys = Object.keys(fields);
    const [row] = await dataSource.query(
      `INSERT INTO ${table} (${keys.join(', ')})
       VALUES (${keys.map((_, index) => `$${index + 1}`).join(', ')}) RETURNING id`,
      Object.values(fields),
    );
    return row.id;
  };

  function storedFile(content: string, extension = '.pdf'): string {
    const file = path.join(resolveUploadsDir(), `subscription-documents-${randomUUID()}${extension}`);
    fs.writeFileSync(file, content);
    written.push(file);
    return file;
  }

  const statement = (detectedBy: string, account = owner) =>
    insert('statements', {
      user_id: account.userId,
      workspace_id: account.workspaceId,
      file_name: 'bank.pdf',
      file_path: '/dev/null',
      file_type: 'pdf',
      file_size: 1,
      file_hash: randomUUID(),
      bank_name: 'other',
      status: 'completed',
      currency: 'EUR',
      parsing_details: JSON.stringify({ detectedBy }),
    });

  const payment = (fields: Record<string, unknown> = {}, account = owner) => {
    booked += 1;
    return insert('transactions', {
      workspace_id: account.workspaceId,
      transaction_date: '2026-12-14',
      counterparty_name: 'ACME Cloud',
      payment_purpose: 'ACME Cloud',
      transaction_type: 'expense',
      amount: booked,
      debit: booked,
      currency: 'EUR',
      is_verified: true,
      ...fields,
    });
  };

  const charge = (transactionId: string) =>
    insert('subscription_charges', {
      workspace_id: owner.workspaceId,
      subscription_id: subscriptionId,
      transaction_id: transactionId,
      amount: 5,
      currency: 'EUR',
      charge_date: '2026-12-14',
      expected_amount: 5,
      match_status: 'matched',
    });

  const receipt = (
    subject: string,
    { parsed = {}, account = owner, ...fields }: Record<string, unknown> & {
      parsed?: Record<string, unknown>;
      account?: E2eAccount;
    } = {},
  ) =>
    insert('receipts', {
      user_id: account.userId,
      workspace_id: account.workspaceId,
      source: 'scan',
      subject,
      sender: 'camera-scan',
      received_at: '2026-12-15T10:00:00Z',
      parsed_data: JSON.stringify({
        amount: 5,
        currency: 'EUR',
        vendor: 'ACME Cloud',
        date: '2026-12-14',
        ...parsed,
      }),
      status: 'draft',
      ...fields,
    });

  const manualExpense = (merchant: string, file?: string) => {
    booked += 1;
    const call = as(owner, request(server()).post('/statements/manual-expense'))
      .field('amount', String(1000 + booked))
      .field('currency', 'EUR')
      .field('merchant', merchant)
      .field('categoryId', categoryId)
      .field('date', '2026-12-01');
    return (
      file ? call.attach('files', Buffer.from(PDF_HEADER + file), { filename: 'bill.pdf' }) : call
    ).expect(201);
  };
  const rowOf = async (statementId: string): Promise<string> =>
    (
      await dataSource.query('SELECT id FROM transactions WHERE statement_id = $1', [statementId])
    )[0].id;

  const exportZip = (
    ids: { statementIds?: string[]; receiptIds?: string[] },
    account = owner,
    workspaceId = owner.workspaceId,
  ) =>
    as(account, request(server()).post('/statements/export-zip'), workspaceId)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .send({ statementIds: [], receiptIds: [], ...ids });
  const contents = (archive: Buffer) =>
    Object.fromEntries(
      new AdmZip(archive)
        .getEntries()
        .map(entry => [
          entry.entryName,
          entry.getData().toString('utf8').replace(PDF_HEADER, ''),
        ]),
    );

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);

    owner = await registerAccount(app, emails[0], 'Member One');
    partner = await registerAccount(app, emails[1], 'Member Two');
    stranger = await registerAccount(app, emails[2], 'Member Three');
    const invite = await as(
      owner,
      request(server()).post(`/workspaces/${owner.workspaceId}/invitations`),
    )
      .send({ email: partner.email, role: 'admin' })
      .expect(201);
    await request(server())
      .post(`/workspaces/invitations/${invite.body.invitation.token}/accept`)
      .set('Authorization', `Bearer ${partner.token}`)
      .expect(200);
    [{ id: ownerMemberId }] = await dataSource.query(
      'SELECT id FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
      [owner.workspaceId, owner.userId],
    );
    [{ id: categoryId }] = (
      await as(owner, request(server()).get('/categories?type=expense')).expect(200)
    ).body;
    subscriptionId = await insert('subscriptions', {
      workspace_id: owner.workspaceId,
      vendor_name: 'ACME Cloud',
      amount: 5,
      currency: 'EUR',
      frequency: 'monthly',
      status: 'active',
    });
  });

  afterAll(async () => {
    for (const file of written) {
      fs.rmSync(file, { force: true });
    }
    if (dataSource) {
      for (const email of emails) {
        await dataSource.query(
          'DELETE FROM receipts WHERE user_id IN (SELECT id FROM users WHERE email = $1)',
          [email],
        );
        await deleteUserByEmail(dataSource, email);
      }
    }
    await app?.close();
  });

  describe('the filter', () => {
    const receipts = async (account = owner, query = '') =>
      (
        await as(
          account,
          request(server()).get(`/receipts/documents?subscription=true&limit=200${query}`),
        ).expect(200)
      ).body.receipts
        .map((item: { subject: string }) => item.subject)
        .sort();
    const statements = async (account = owner, query = '') =>
      (
        await as(
          account,
          request(server()).get(`/statements?subscription=true&limit=200${query}`),
        ).expect(200)
      ).body.data
        .map((item: { id: string }) => item.id)
        .sort();

    let paid: string;
    let privatePayment: string;

    beforeAll(async () => {
      const approved = await payment();
      await charge(approved);
      await receipt('approved onto a charge', { transaction_id: approved });

      const scan = await statement('receipt-scan');
      await charge(await payment({ statement_id: scan }));
      await receipt('scan not approved yet', { statement_id: scan });

      await receipt('bought once', { transaction_id: await payment() });
      await receipt('no payment yet');

      const refused = await payment();
      await charge(refused);
      await insert('subscription_match_rejections', {
        workspace_id: owner.workspaceId,
        subscription_id: subscriptionId,
        transaction_id: refused,
      });
      await receipt('refused', { transaction_id: refused });

      privatePayment = await payment({ owner_member_id: ownerMemberId, is_private: true });
      await charge(privatePayment);
      await receipt('private to its owner', { transaction_id: privatePayment });

      // A bank statement photographed as a receipt: one of its rows is a charge.
      const bank = await statement('bank-parser');
      await charge(await payment({ statement_id: bank }));
      await receipt('bank statement through the scan', { statement_id: bank });

      paid = (await manualExpense('ACME Cloud', 'manual bill')).body.id;
      await charge(await rowOf(paid));
      const withoutFile = (await manualExpense('ACME Cloud without a file')).body.id;
      await charge(await rowOf(withoutFile));
      await manualExpense('Example Grocer', 'not a subscription');
    });

    it('keeps the receipts whose payment is a subscription’s', async () => {
      expect(await receipts()).toEqual([
        'approved onto a charge',
        'private to its owner',
        'scan not approved yet',
      ]);
    });

    it('does not tell another member which private payment is a subscription', async () => {
      expect(await receipts(partner)).toEqual(['approved onto a charge', 'scan not approved yet']);
    });

    it('keeps a manual expense with a file, not a bank statement with such a row', async () => {
      expect(await statements()).toEqual([paid]);
    });

    it('combines with the other filters', async () => {
      expect(await statements(owner, '&dateMode=after&dateFrom=2026-12-31')).toEqual([]);
      expect(await statements(owner, '&search=ACME')).toEqual([paid]);
      expect(await receipts(owner, '&status=approved')).toEqual([]);
    });

    it('shows nothing of it in another workspace', async () => {
      const answer = await as(
        stranger,
        request(server()).get('/receipts/documents?subscription=true'),
        stranger.workspaceId,
      ).expect(200);
      expect(answer.body.receipts).toEqual([]);
    });
  });

  describe('the ZIP', () => {
    it('files receipts and expenses by month and vendor, two alike side by side', async () => {
      const first = await receipt('first', { attachment_paths: [storedFile('first')] });
      const second = await receipt('second', { attachment_paths: [storedFile('second')] });
      const undated = await receipt('undated', {
        parsed: { date: null, vendor: 'Example/Studio' },
        attachment_paths: [storedFile('undated', '.png')],
      });
      const expense = (await manualExpense('Example Host', 'expense bill')).body.id;

      const answer = await exportZip({
        receiptIds: [first, second, undated],
        statementIds: [expense],
      }).expect(200);

      expect(answer.headers['x-missing-files']).toBe('0');
      expect(contents(answer.body)).toEqual({
        '2026-12/ACME Cloud/2026-12-14 ACME Cloud.pdf': 'first',
        '2026-12/ACME Cloud/2026-12-14 ACME Cloud (2).pdf': 'second',
        'no-date/Example-Studio/Example-Studio.png': 'undated',
        '2026-12/Example Host/2026-12-01 Example Host.pdf': 'expense bill',
      });
    });

    it('says how many files could not be read', async () => {
      const readable = await receipt('readable', { attachment_paths: [storedFile('readable')] });
      const gone = storedFile('gone');
      fs.rmSync(gone);
      const lost = await receipt('lost', { attachment_paths: [gone] });
      const none = await receipt('none', { attachment_paths: [] });

      const answer = await exportZip({ receiptIds: [lost, readable, none] }).expect(200);

      expect(answer.headers['x-missing-files']).toBe('2');
      expect(Object.values(contents(answer.body))).toEqual(['readable']);
    });

    it('answers 404 when not one file could be read', async () => {
      const none = await receipt('none at all', { attachment_paths: [] });
      await exportZip({ receiptIds: [none] }).expect(404);
    });

    it('leaves out documents of another workspace', async () => {
      const mine = await receipt('mine', { attachment_paths: [storedFile('mine')] });
      const theirs = await receipt('theirs', {
        account: stranger,
        attachment_paths: [storedFile('theirs')],
      });
      const bill = (await manualExpense('Example Host Two', 'my bill')).body.id;

      const answer = await exportZip({ receiptIds: [mine, theirs] }).expect(200);
      expect(answer.headers['x-missing-files']).toBe('1');
      expect(Object.values(contents(answer.body))).toEqual(['mine']);

      await exportZip(
        { receiptIds: [mine], statementIds: [bill] },
        stranger,
        stranger.workspaceId,
      ).expect(404);
      await exportZip({ receiptIds: [mine] }, stranger).expect(403);
    });

    it('gives a document with a private row to the row’s owner alone', async () => {
      const hidden = { owner_member_id: ownerMemberId, is_private: true };
      const shared = await receipt('shared', { attachment_paths: [storedFile('shared')] });
      const attached = await receipt('attached', {
        transaction_id: await payment(hidden),
        attachment_paths: [storedFile('attached')],
      });
      const scan = await statement('receipt-scan');
      await payment({ ...hidden, statement_id: scan });
      const scanned = await receipt('scanned', {
        statement_id: scan,
        attachment_paths: [storedFile('scanned')],
      });
      const bill = (await manualExpense('Example Jeweller', 'ring')).body.id;
      await dataSource.query(
        'UPDATE transactions SET is_private = true, owner_member_id = $2 WHERE statement_id = $1',
        [bill, ownerMemberId],
      );
      const ids = { receiptIds: [shared, attached, scanned], statementIds: [bill] };

      const forPartner = await exportZip(ids, partner).expect(200);
      expect(forPartner.headers['x-missing-files']).toBe('3');
      expect(Object.values(contents(forPartner.body))).toEqual(['shared']);

      const forOwner = await exportZip(ids).expect(200);
      expect(forOwner.headers['x-missing-files']).toBe('0');
      expect(Object.values(contents(forOwner.body)).sort()).toEqual([
        'attached',
        'ring',
        'scanned',
        'shared',
      ]);
    });

    it('counts a private row on a split part, or on the scan’s receipt, as the document’s own', async () => {
      const hidden = { owner_member_id: ownerMemberId, is_private: true };
      const group = randomUUID();
      const shown = await payment({ split_group_id: group });
      await payment({ ...hidden, split_group_id: group });
      const split = await receipt('split', {
        transaction_id: shown,
        attachment_paths: [storedFile('split')],
      });
      await exportZip({ receiptIds: [split] }, partner).expect(404);
      await exportZip({ receiptIds: [split] }).expect(200);

      const scan = (await manualExpense('Example Gift Shop', 'gift')).body.id;
      await exportZip({ statementIds: [scan] }, partner).expect(200);
      await receipt('scan of a private payment', {
        statement_id: scan,
        transaction_id: await payment(hidden),
      });
      await exportZip({ statementIds: [scan] }, partner).expect(404);
      await exportZip({ statementIds: [scan] }).expect(200);
    });

    it('keeps a private row from a viewer who is no member, and one without an owner from all', async () => {
      const archives = app.get(DocumentArchiveService);
      const owned = await receipt('owned', {
        transaction_id: await payment({ owner_member_id: ownerMemberId, is_private: true }),
        attachment_paths: [storedFile('owned')],
      });
      const ownerless = await receipt('ownerless', {
        transaction_id: await payment({ is_private: true }),
        attachment_paths: [storedFile('ownerless')],
      });
      const build = (viewer: string | null, id: string) =>
        archives.build(owner.workspaceId, viewer, { receiptIds: [id], statementIds: [] });

      await expect(build(null, owned)).rejects.toMatchObject({ status: 404 });
      await expect(build(ownerMemberId, ownerless)).rejects.toMatchObject({ status: 404 });
    });

    it('stops and leaves no file behind when the person cancels', async () => {
      const big = 'x'.repeat(2_000_000);
      const ids = await Promise.all(
        Array.from({ length: 40 }, (_, index) =>
          receipt(`big ${index}`, { attachment_paths: [storedFile(big)] }),
        ),
      );
      const leftovers = () => fs.readdirSync(os.tmpdir()).filter(name => name.startsWith('documents-'));
      const before = leftovers();
      const sent = exportZip({ receiptIds: ids });
      sent.then(
        () => undefined,
        () => undefined,
      );
      await vi.waitFor(() => expect(leftovers().length).toBeGreaterThan(before.length), {
        interval: 1,
      });
      sent.abort();
      await vi.waitFor(() => expect(leftovers()).toEqual(before), { timeout: 10_000 });
    });

    it('leaves out documents in the trash', async () => {
      const bill = (await manualExpense('Example Trash', 'binned')).body.id;
      await dataSource.query('UPDATE statements SET deleted_at = now() WHERE id = $1', [bill]);
      await exportZip({ statementIds: [bill] }).expect(404);
    });

    it('refuses ids that are not ids', async () => {
      await exportZip({ receiptIds: ['../secret'] }).expect(400);
    });
  });
});
