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
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * A document's file, its picture and its contents, for a member of the
 * workspace who does not own one of its rows: every route answers
 * as for a document that is not there.
 */
describe('Document files follow their rows (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = ['owner', 'partner', 'stranger'].map(
    name => `document-files-follow-rows-${name}-${stamp}@example.com`,
  );
  let owner: E2eAccount;
  let partner: E2eAccount;
  let stranger: E2eAccount;
  let ownerMemberId: string;
  let categoryId: string;
  const written: string[] = [];
  let booked = 0;
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');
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
    const file = path.join(resolveUploadsDir(), `document-files-follow-rows-${randomUUID()}${extension}`);
    fs.writeFileSync(file, content);
    written.push(file);
    return file;
  }

  const payment = (fields: Record<string, unknown> = {}) => {
    booked += 1;
    return insert('transactions', {
      workspace_id: owner.workspaceId,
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
  const hidden = () => ({ owner_member_id: ownerMemberId, is_private: true });

  const manualExpense = (merchant: string, file: string) => {
    booked += 1;
    return as(owner, request(server()).post('/statements/manual-expense'))
      .field('amount', String(1000 + booked))
      .field('currency', 'EUR')
      .field('merchant', merchant)
      .field('categoryId', categoryId)
      .field('date', '2026-12-01')
      .attach('files', Buffer.from(PDF_HEADER + file), { filename: `${randomUUID()}.pdf` })
      .expect(201);
  };
  /** A manual expense with a file; its one row is the owner's alone when asked. */
  const bill = async (merchant: string, content: string, makePrivate: boolean) => {
    const id: string = (await manualExpense(merchant, content)).body.id;
    if (makePrivate) {
      await dataSource.query(
        'UPDATE transactions SET is_private = true, owner_member_id = $2 WHERE statement_id = $1',
        [id, ownerMemberId],
      );
    }
    return id;
  };
  const receipt = (subject: string, fields: Record<string, unknown> = {}) =>
    insert('receipts', {
      user_id: owner.userId,
      workspace_id: owner.workspaceId,
      source: 'scan',
      subject,
      sender: 'camera-scan',
      received_at: '2026-12-15T10:00:00Z',
      parsed_data: JSON.stringify({ amount: 5, currency: 'EUR', vendor: subject }),
      status: 'draft',
      ...fields,
    });
  const imageReceipt = (subject: string, fields: Record<string, unknown> = {}) => {
    const file = path.join(resolveUploadsDir(), `document-files-follow-rows-${randomUUID()}.png`);
    fs.writeFileSync(file, PNG);
    written.push(file);
    return receipt(subject, {
      attachment_paths: [file],
      metadata: JSON.stringify({ attachments: [{ filename: path.basename(file), mimeType: 'image/png' }] }),
      ...fields,
    });
  };

  const get = (account: E2eAccount, url: string) =>
    as(account, request(server()).get(url))
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      });
  const missing = () => get(partner, `/statements/${randomUUID()}/file`);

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

  describe('what a statement says about its file', () => {
    const json = async (account: E2eAccount, url: string) =>
      JSON.parse((await get(account, url).expect(200)).body.toString());

    const setup = async () => {
      const id = await bill('Example Jeweller', 'a ring', true);
      const name: string = (await json(owner, `/statements/${id}`)).fileName;
      await dataSource.query(
        `UPDATE statements SET parsing_details = $2 WHERE id = $1`,
        [id, JSON.stringify({ importPreview: { rows: [{ description: 'Gold ring ACME' }] } })],
      );
      return { id, name };
    };

    it('shows another member a placeholder and no preview, in the list and the detail', async () => {
      const { id, name } = await setup();
      const listed = async (account: E2eAccount) =>
        (await json(account, '/statements?limit=100')).data.find((row: { id: string }) => row.id === id);

      const forOwner = await listed(owner);
      expect(forOwner.fileName).toBe(name);
      expect(forOwner.fileAvailable).not.toBe(false);
      expect(JSON.stringify(forOwner)).toContain('Gold ring ACME');

      const forPartner = await listed(partner);
      expect(forPartner.fileName).toBe('—');
      expect(forPartner.fileAvailable).toBe(false);
      expect(JSON.stringify(forPartner)).not.toContain(name);
      expect(JSON.stringify(forPartner)).not.toContain('Gold ring ACME');

      const detail = await json(partner, `/statements/${id}`);
      expect(detail.fileName).toBe('—');
      expect(detail.fileAvailable).toBe(false);
      expect(JSON.stringify(detail)).not.toContain('Gold ring ACME');
    });

    it('does not find it by its file name for another member', async () => {
      const { id, name } = await setup();
      const stem = name.replace(/\.pdf$/, '');
      const found = async (account: E2eAccount, url: string) =>
        JSON.stringify(await json(account, url)).includes(id);

      expect(await found(owner, `/statements?search=${stem}`)).toBe(true);
      expect(await found(partner, `/statements?search=${stem}`)).toBe(false);
      expect(await found(owner, `/search?q=${stem}`)).toBe(true);
      expect(await found(partner, `/search?q=${stem}`)).toBe(false);
    });

    it('lists it in Storage and recent searches under the placeholder', async () => {
      const { id, name } = await setup();
      const storage = JSON.stringify(await json(partner, '/storage/files'));
      expect(storage).not.toContain(name);
      expect(JSON.stringify(await json(owner, '/storage/files'))).toContain(name);
      const recent = JSON.stringify(await json(partner, '/search/recent'));
      expect(recent).not.toContain(name);
      expect(JSON.stringify(await json(owner, '/search/recent'))).toContain(id);
    });
  });

  describe('a statement', () => {
    it.each(['file', 'view'])('keeps its %s from another member, gives it to the owner', async route => {
      const shared = await bill('Example Shop', 'in the open', false);
      const secret = await bill('Example Jeweller', 'the ring', true);

      expect((await get(partner, `/statements/${shared}/${route}`).expect(200)).body.toString()).toContain('in the open');
      expect((await get(owner, `/statements/${secret}/${route}`).expect(200)).body.toString()).toContain('the ring');

      const refused = await get(partner, `/statements/${secret}/${route}`).expect(404);
      expect(refused.body.toString()).not.toContain('the ring');
      // The same answer as for a statement that is not there.
      const absent = await missing().expect(404);
      expect(JSON.parse(refused.body.toString()).error).toEqual(
        JSON.parse(absent.body.toString()).error,
      );
    });

    it('keeps its picture from another member', async () => {
      const secret = await bill('Example Gallery', 'a picture', true);
      await get(partner, `/statements/${secret}/thumbnail`).expect(404);
    });

    it('follows a row of the receipt whose scan it is', async () => {
      const scan = await bill('Example Gift Shop', 'a gift', false);
      await get(partner, `/statements/${scan}/file`).expect(200);
      await receipt('scan of an owner-only payment', {
        statement_id: scan,
        transaction_id: await payment(hidden()),
      });
      await get(partner, `/statements/${scan}/file`).expect(404);
      await get(owner, `/statements/${scan}/file`).expect(200);
    });

    it('leaves it out of the ZIP of all statements', async () => {
      const shared = await bill('Example Open Shop', 'zip open', false);
      const secret = await bill('Example Closed Shop', 'zip closed', true);
      const names = async (account: E2eAccount) =>
        new AdmZip((await get(account, '/statements/export-zip').expect(200)).body)
          .getEntries()
          .map(entry => entry.getData().toString('utf8'));

      const forPartner = (await names(partner)).join('|');
      expect(forPartner).toContain('zip open');
      expect(forPartner).not.toContain('zip closed');
      expect((await names(owner)).join('|')).toContain('zip closed');
      expect([shared, secret]).toHaveLength(2);
    });

    it.each(['view', 'download'])('keeps its %s in Storage from another member', async action => {
      const secret = await bill(`Example Vault ${action}`, `vault ${action}`, true);
      await get(partner, `/storage/files/${secret}/${action}`).expect(404);
      expect((await get(owner, `/storage/files/${secret}/${action}`).expect(200)).body.toString()).toContain(`vault ${action}`);
    });
  });

  describe('a receipt', () => {
    it('keeps its file and its picture from another member, gives them to the owner', async () => {
      const shared = await imageReceipt('in the open');
      const secret = await imageReceipt('the ring', { transaction_id: await payment(hidden()) });

      for (const route of ['file', 'thumbnail']) {
        await get(partner, `/receipts/${shared}/${route}`).expect(200);
        await get(owner, `/receipts/${secret}/${route}`).expect(200);
        const refused = await get(partner, `/receipts/${secret}/${route}`).expect(404);
        const absent = await get(partner, `/receipts/${randomUUID()}/${route}`).expect(404);
        expect(refused.body.toString()).toEqual(absent.body.toString());
      }
    });

    it('keeps its record from another member, gives it to the owner', async () => {
      const secret = await imageReceipt('the ring record', {
        transaction_id: await payment(hidden()),
      });
      await get(owner, `/receipts/${secret}`).expect(200);
      const refused = await get(partner, `/receipts/${secret}`);
      const absent = await get(partner, `/receipts/${randomUUID()}`);
      expect(refused.status).toBe(absent.status);
      expect(refused.status).toBeGreaterThanOrEqual(400);
      expect(refused.body.toString()).not.toContain('the ring record');
      expect(JSON.parse(refused.body.toString()).error).toEqual(
        JSON.parse(absent.body.toString()).error,
      );
    });

    it('follows a row on a split part', async () => {
      const group = randomUUID();
      const shown = await payment({ split_group_id: group });
      await payment({ ...hidden(), split_group_id: group });
      const split = await imageReceipt('split', { transaction_id: shown });
      await get(partner, `/receipts/${split}/file`).expect(404);
      await get(owner, `/receipts/${split}/file`).expect(200);
    });
  });

  describe('a link anyone can open', () => {
    const link = async (id: string) =>
      (
        await as(owner, request(server()).post(`/storage/files/${id}/share`))
          .send({ permission: 'download' })
          .expect(201)
      ).body.token as string;
    const open = (token: string, suffix = '') =>
      request(server())
        .get(`/storage/shared/${token}${suffix}`)
        .buffer(true)
        .parse((res, done) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => chunks.push(chunk));
          res.on('end', () => done(null, Buffer.concat(chunks)));
        });

    it('stops serving a file once one of its rows becomes its owner alone', async () => {
      const id = await bill('Example Linked Shop', 'linked bytes', false);
      const token = await link(id);
      await open(token).expect(200);
      expect((await open(token, '/download').expect(200)).body.toString()).toContain('linked bytes');

      await dataSource.query(
        'UPDATE transactions SET is_private = true, owner_member_id = $2 WHERE statement_id = $1',
        [id, ownerMemberId],
      );

      const page = await open(token).expect(404);
      const download = await open(token, '/download').expect(404);
      const dead = await open('0'.repeat(64)).expect(404);
      expect(JSON.parse(page.body.toString()).error).toEqual(JSON.parse(dead.body.toString()).error);
      expect(download.body.toString()).not.toContain('linked bytes');
    });
  });

  describe('someone outside the workspace', () => {
    it('is answered the same for a file with an owner-only row and for any other', async () => {
      const plain = await bill('Example Plain Shop', 'plain', false);
      const secret = await bill('Example Sealed Shop', 'sealed', true);
      const ask = (id: string) =>
        request(server())
          .get(`/storage/files/${id}/download`)
          .set('Authorization', `Bearer ${stranger.token}`);
      const first = await ask(plain);
      const second = await ask(secret);
      expect(second.status).toBe(first.status);
      expect(second.body.error?.code).toBe(first.body.error?.code);
    });
  });

  describe('the tax pack', () => {
    it('leaves out the statement file of a document with a row the member may not read', async () => {
      const id = await bill('Example Mixed Shop', 'mixed bytes', false);
      await payment({ statement_id: id, is_private: true, owner_member_id: ownerMemberId });
      await dataSource.query('UPDATE statements SET total_transactions = 2 WHERE id = $1', [id]);

      const pack = async (account: E2eAccount) =>
        get(account, '/tax/pack?from=2026-11-01&to=2026-12-31&scope=all').expect(200);
      const text = (archive: Buffer) =>
        new AdmZip(archive)
          .getEntries()
          .map(entry => `${entry.entryName}:${entry.getData().toString('utf8')}`)
          .join('\n');

      const forPartner = text((await pack(partner)).body);
      expect(forPartner).not.toContain('mixed bytes');
      expect(forPartner).toMatch(/\d+ document\(s\) could not be added/);
      expect(text((await pack(owner)).body)).toContain('mixed bytes');
    });
  });

  describe('receipt lists', () => {
    const lists = [
      { name: 'the list', url: '/receipts?limit=100', rows: (body: any) => body.data },
      {
        name: 'the documents list',
        url: '/receipts/documents?limit=100',
        rows: (body: any) => body.receipts,
      },
    ];

    it.each(lists)('$name leaves out a receipt with an owner-only row, and its total', async list => {
      const open = await imageReceipt('listed in the open');
      const sealed = await imageReceipt('listed sealed', { transaction_id: await payment(hidden()) });
      const read = async (account: E2eAccount) => {
        const body = JSON.parse((await get(account, list.url).expect(200)).body.toString());
        return { ids: list.rows(body).map((row: { id: string }) => row.id), total: body.total };
      };

      const forOwner = await read(owner);
      const forPartner = await read(partner);
      expect(forOwner.ids).toEqual(expect.arrayContaining([open, sealed]));
      expect(forPartner.ids).toContain(open);
      expect(forPartner.ids).not.toContain(sealed);
      expect(forPartner.total).toBeLessThan(forOwner.total);
    });

    it('the trash leaves it out too', async () => {
      const sealed = await imageReceipt('trashed sealed', {
        transaction_id: await payment(hidden()),
        deleted_at: new Date().toISOString(),
      });
      const ids = async (account: E2eAccount) =>
        JSON.parse((await get(account, '/receipts/trash?limit=100').expect(200)).body.toString())
          .receipts.map((row: { id: string }) => row.id);
      expect(await ids(owner)).toContain(sealed);
      expect(await ids(partner)).not.toContain(sealed);
    });
  });
});
