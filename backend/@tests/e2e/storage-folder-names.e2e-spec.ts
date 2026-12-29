import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * A storage folder needs a name with something in it, and two folders the
 * same person sees never share one: spaces around it and letter case aside.
 */
describe('Storage folder names (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `folder-names-${Date.now()}@example.com`;
  const folderName = 'Receipts 2026';
  let owner: E2eAccount;

  const as = (method: 'get' | 'post' | 'patch', url: string) =>
    request(app.getHttpServer())
      [method](url)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('x-workspace-id', owner.workspaceId);
  const codeOf = (body: { error?: { code?: string }; code?: string }) => body.error?.code ?? body.code;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    owner = await registerAccount(app, email, 'Member One');
  }, 120_000);

  afterAll(async () => {
    if (dataSource) await deleteUserByEmail(dataSource, email);
    await app?.close();
  });

  it('stores the name without the spaces around it', async () => {
    const res = await as('post', '/storage/folders').send({ name: `  ${folderName}  ` }).expect(201);
    expect(res.body.name).toBe(folderName);
  });

  it('refuses a name of spaces only', async () => {
    const res = await as('post', '/storage/folders').send({ name: '   ' }).expect(400);
    expect(codeOf(res.body)).toBe('STORAGE_FOLDER_NAME_EMPTY');
  });

  it('refuses a second folder with the same name, whatever its case', async () => {
    const res = await as('post', '/storage/folders')
      .send({ name: folderName.toUpperCase() })
      .expect(409);
    expect(codeOf(res.body)).toBe('STORAGE_FOLDER_NAME_TAKEN');
    const list = await as('get', '/storage/folders').expect(200);
    expect(list.body.filter((f: { name: string }) => f.name === folderName)).toHaveLength(1);
  });

  it('refuses renaming a folder to another folder’s name or to spaces, and keeps its own name', async () => {
    const other = await as('post', '/storage/folders').send({ name: 'Contracts' }).expect(201);

    const taken = await as('patch', `/storage/folders/${other.body.id}`)
      .send({ name: ` ${folderName} ` })
      .expect(409);
    expect(codeOf(taken.body)).toBe('STORAGE_FOLDER_NAME_TAKEN');
    const blank = await as('patch', `/storage/folders/${other.body.id}`)
      .send({ name: ' ' })
      .expect(400);
    expect(codeOf(blank.body)).toBe('STORAGE_FOLDER_NAME_EMPTY');

    const own = await as('patch', `/storage/folders/${other.body.id}`)
      .send({ name: 'contracts' })
      .expect(200);
    expect(own.body.name).toBe('contracts');
  });

  it('makes one folder of eight created with one name at the same moment', async () => {
    const name = 'Race Folder';
    const answers = await Promise.all(
      Array.from({ length: 8 }, () => as('post', '/storage/folders').send({ name })),
    );

    expect(answers.map(a => a.status).sort()).toEqual([201, ...Array(7).fill(409)]);
    const rows = await dataSource.query(
      'SELECT id FROM folders WHERE workspace_id = $1 AND name = $2',
      [owner.workspaceId, name],
    );
    expect(rows).toHaveLength(1);
  });

  it('still saves a folder under its own name when a twin from before exists', async () => {
    const legacy = await as('post', '/storage/folders').send({ name: 'Legacy' }).expect(201);
    await dataSource.query(
      `INSERT INTO folders (name, user_id, workspace_id)
       SELECT 'legacy', user_id, workspace_id FROM folders WHERE id = $1`,
      [legacy.body.id],
    );

    const res = await as('patch', `/storage/folders/${legacy.body.id}`)
      .send({ name: 'Legacy' })
      .expect(200);
    expect(res.body.name).toBe('Legacy');
  });

  it('takes a name in another Unicode form as the same name', async () => {
    const composed = 'Caf\u00e9';
    const decomposed = 'Cafe\u0301';
    const first = await as('post', '/storage/folders').send({ name: composed }).expect(201);
    expect(first.body.name).toBe(composed);

    const res = await as('post', '/storage/folders').send({ name: decomposed }).expect(409);
    expect(codeOf(res.body)).toBe('STORAGE_FOLDER_NAME_TAKEN');
  });

  it('leaves another workspace free to use the same name', async () => {
    const otherEmail = `folder-names-other-${Date.now()}@example.com`;
    const other = await registerAccount(app, otherEmail, 'Member Two');
    try {
      await request(app.getHttpServer())
        .post('/storage/folders')
        .set('Authorization', `Bearer ${other.token}`)
        .set('x-workspace-id', other.workspaceId)
        .send({ name: folderName })
        .expect(201);
    } finally {
      await deleteUserByEmail(dataSource, otherEmail);
    }
  });
});
