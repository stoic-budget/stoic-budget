import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import sharp from 'sharp';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { BankName, FileType, Statement, StatementStatus } from '../../src/entities/statement.entity';
import { Transaction, TransactionType } from '../../src/entities/transaction.entity';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * A payee's own logo end to end: a website, an uploaded picture, what the lists
 * answer, what a merge keeps, and which files stay on disk.
 */
describe('Payee logos (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = {
    owner: `payee-logos-${stamp}@example.com`,
    other: `payee-logos-other-${stamp}@example.com`,
  };
  const previousUploads = process.env.UPLOADS_DIR;
  const uploads = mkdtempSync(join(tmpdir(), 'payee-logos-'));
  let owner: E2eAccount;
  let other: E2eAccount;
  let png: Buffer;

  const as = (account: E2eAccount, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', account.workspaceId);
  const server = () => app.getHttpServer();
  const onDisk = () => {
    const directory = join(uploads, 'payee-logos');
    return existsSync(directory) ? readdirSync(directory) : [];
  };
  const fileOf = (logoUrl: string) => logoUrl.split('/').at(-1) as string;

  const book = (counterpartyName: string) => {
    const transactions = dataSource.getRepository(Transaction);
    return transactions.save(
      transactions.create({
        workspaceId: owner.workspaceId,
        transactionDate: new Date('2026-05-10'),
        counterpartyName,
        paymentPurpose: counterpartyName,
        debit: 10,
        amount: 10,
        currency: 'EUR',
        transactionType: TransactionType.EXPENSE,
        isVerified: true,
      }),
    );
  };
  const payeeOf = async (name: string) => {
    const row = await book(name);
    return { id: row.payeeId as string, transactionId: row.id };
  };
  const upload = (
    account: E2eAccount,
    id: string,
    file: Buffer = png,
    options = { filename: 'logo.png', contentType: 'image/png' },
  ) => as(account, request(server()).put(`/payees/${id}/logo`)).attach('logo', file, options);
  const website = (id: string, value: string | null) =>
    as(owner, request(server()).put(`/payees/${id}/website`).send({ website: value }));
  const payee = async (id: string) =>
    (await as(owner, request(server()).get(`/payees/${id}`)).expect(200)).body;

  beforeAll(async () => {
    process.env.UPLOADS_DIR = uploads;
    png = await sharp({
      create: { width: 400, height: 200, channels: 4, background: { r: 10, g: 90, b: 60, alpha: 1 } },
    })
      .png()
      .toBuffer();
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, emails.owner, 'Member One');
    other = await registerAccount(app, emails.other, 'Member Two');
  });

  afterAll(async () => {
    for (const email of Object.values(emails)) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
    if (previousUploads === undefined) delete process.env.UPLOADS_DIR;
    else process.env.UPLOADS_DIR = previousUploads;
  });

  it('keeps an uploaded picture small, replaces it, and removes it with its file', async () => {
    const { id } = await payeeOf('Example Aid');
    const first = (await upload(owner, id).expect(200)).body;
    expect(first.logoUrl).toMatch(/^\/uploads\/payee-logos\/[0-9a-f-]{36}\.webp$/);
    const stored = await sharp(join(uploads, 'payee-logos', fileOf(first.logoUrl))).metadata();
    expect(stored).toMatchObject({ format: 'webp', width: 128, height: 64 });

    const second = (await upload(owner, id).expect(200)).body;
    expect(second.logoUrl).not.toBe(first.logoUrl);
    expect(onDisk()).not.toContain(fileOf(first.logoUrl));
    expect(onDisk()).toContain(fileOf(second.logoUrl));
    expect((await payee(id)).logoUrl).toBe(second.logoUrl);

    const removed = (await as(owner, request(server()).delete(`/payees/${id}/logo`)).expect(200)).body;
    expect(removed).toEqual({ logoUrl: null, website: null });
    expect(onDisk()).not.toContain(fileOf(second.logoUrl));
  });

  it('leaves one file after several uploads at once', async () => {
    const { id } = await payeeOf('Example Orchestra');
    const before = onDisk();
    const answers = await Promise.all([1, 2, 3, 4].map(() => upload(owner, id)));
    expect(answers.map(answer => answer.status)).toEqual([200, 200, 200, 200]);
    const left = onDisk().filter(file => !before.includes(file));
    expect(left).toEqual([fileOf((await payee(id)).logoUrl)]);
  });

  it('refuses what is not a small raster picture and keeps the logo there was', async () => {
    const { id } = await payeeOf('Example Choir');
    const { logoUrl } = (await upload(owner, id).expect(200)).body;
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>');

    await upload(owner, id, svg, { filename: 'a.svg', contentType: 'image/svg+xml' }).expect(400);
    // The declared type does not decide: the bytes do.
    await upload(owner, id, svg, { filename: 'a.png', contentType: 'image/png' }).expect(400);
    // One with a size, which sharp could draw, and another kind of raster.
    const sized = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64"/></svg>',
    );
    await upload(owner, id, sized, { filename: 'a.png', contentType: 'image/png' }).expect(400);
    const gif = await sharp(png).gif().toBuffer();
    await upload(owner, id, gif, { filename: 'a.png', contentType: 'image/png' }).expect(400);
    await upload(owner, id, png.subarray(0, 60)).expect(400);
    await upload(owner, id, Buffer.alloc(5 * 1024 * 1024 + 1)).expect(413);
    await as(owner, request(server()).put(`/payees/${id}/logo`)).expect(400);

    expect((await payee(id)).logoUrl).toBe(logoUrl);
    expect(onDisk()).toContain(fileOf(logoUrl));
  });

  it('keeps the domain of a website, clears it, and refuses what is none', async () => {
    const { id } = await payeeOf('Example Shelter');
    const saved = (await website(id, 'https://www.example.org/about').expect(200)).body;
    expect(saved).toEqual({ logoUrl: null, website: 'example.org' });
    await website(id, 'not a site').expect(400);
    expect((await payee(id)).website).toBe('example.org');
    expect((await website(id, ' ').expect(200)).body.website).toBeNull();
  });

  it('answers the logo wherever the payee is listed', async () => {
    const { id, transactionId } = await payeeOf('Example Museum');
    await website(id, 'museum.example.org').expect(200);
    const { logoUrl } = (await upload(owner, id).expect(200)).body;
    const logo = { logoUrl, website: 'museum.example.org' };

    const overview = (
      await as(owner, request(server()).get('/payees/overview?month=2026-05&limit=200')).expect(200)
    ).body;
    expect(overview.rows.find((row: { id: string }) => row.id === id)).toMatchObject(logo);
    const list = (
      await as(owner, request(server()).get('/payees?search=Museum')).expect(200)
    ).body;
    expect(list.data[0]).toMatchObject(logo);
    const marks = (
      await as(owner, request(server()).get(`/item-images/transactions?ids=${transactionId}`)).expect(200)
    ).body;
    expect(marks.vendors).toEqual([
      { subjectId: transactionId, name: 'Example Museum', domain: null, ...logo },
    ]);
  });

  it("does not touch another workspace's payee", async () => {
    const { id } = await payeeOf('Example Library');
    await upload(owner, id).expect(200);
    const before = await payee(id);
    await upload(other, id).expect(404);
    await as(other, request(server()).delete(`/payees/${id}/logo`)).expect(404);
    await as(other, request(server()).put(`/payees/${id}/website`).send({ website: 'example.org' })).expect(404);
    expect(await payee(id)).toEqual(before);
  });

  it('lets nobody who may only look change a logo', async () => {
    const { id } = await payeeOf('Example Theatre');
    const [{ id: memberId }] = await dataSource.query(
      'SELECT id FROM users WHERE email = $1',
      [emails.other],
    );
    await dataSource.query(
      `INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'viewer')`,
      [owner.workspaceId, memberId],
    );
    const viewer = { ...other, workspaceId: owner.workspaceId };
    await as(viewer, request(server()).get(`/payees/${id}`)).expect(200);
    await upload(viewer, id).expect(403);
    await as(viewer, request(server()).put(`/payees/${id}/website`).send({ website: 'example.org' })).expect(403);
    await as(viewer, request(server()).delete(`/payees/${id}/logo`)).expect(403);
  });

  it('a merge keeps the logo of the payee that stays, else takes one, and leaves no file behind', async () => {
    const [kept, plain, withPicture, withWebsite] = await Promise.all(
      ['Alpha Studio', 'Bravo Garden', 'Charlie Harbour', 'Delta Workshop'].map(payeeOf),
    );
    const taken = (await upload(owner, withPicture.id).expect(200)).body.logoUrl as string;
    await website(withWebsite.id, 'delta.example.org').expect(200);
    const merge = (id: string, sourceIds: string[]) =>
      as(owner, request(server()).post(`/payees/${id}/merge`).send({ sourceIds })).expect(201);

    // Nothing of its own: the picture goes first, and its file stays.
    await merge(plain.id, [withWebsite.id, withPicture.id]);
    expect(await payee(plain.id)).toMatchObject({ logoUrl: taken, website: null });
    expect(onDisk()).toContain(fileOf(taken));

    // A website of its own: the other's picture is not taken, and its file goes.
    await website(kept.id, 'alpha.example.org').expect(200);
    await merge(kept.id, [plain.id]);
    expect(await payee(kept.id)).toMatchObject({ logoUrl: null, website: 'alpha.example.org' });
    expect(onDisk()).not.toContain(fileOf(taken));
  });

  it('leaves no file of a name a bank cut short once it joins the full one', async () => {
    const full = await payeeOf('Example Orchard Kitchen');
    // A name of its own first, so that it gets a payee of its own.
    const cut = await payeeOf('Other Bakehouse');
    await dataSource.query(
      "UPDATE payee_aliases SET payee_key = 'example orchard kit' WHERE payee_id = $1",
      [cut.id],
    );
    await dataSource.query("UPDATE payees SET name = 'Example Orchard Kit' WHERE id = $1", [cut.id]);
    const kept = (await upload(owner, full.id).expect(200)).body.logoUrl as string;
    const dropped = (await upload(owner, cut.id).expect(200)).body.logoUrl as string;
    const statement = await dataSource.getRepository(Statement).save({
      workspaceId: owner.workspaceId,
      userId: owner.userId,
      fileName: 'example.csv',
      filePath: '/tmp/example.csv',
      fileType: FileType.CSV,
      fileSize: 1,
      fileHash: `payee-logos-${stamp}`,
      bankName: BankName.OTHER,
      currency: 'EUR',
      status: StatementStatus.COMPLETED,
    });
    await dataSource.query(
      'UPDATE transactions SET statement_id = $1, is_verified = false, category_id = NULL WHERE id = $2',
      [statement.id, cut.transactionId],
    );

    await as(
      owner,
      request(server()).post(`/classification/statements/${statement.id}/suggestions`),
    ).expect(200);

    await as(owner, request(server()).get(`/payees/${cut.id}`)).expect(404);
    expect((await payee(full.id)).logoUrl).toBe(kept);
    expect(onDisk()).toContain(fileOf(kept));
    expect(onDisk()).not.toContain(fileOf(dropped));
  });
});
