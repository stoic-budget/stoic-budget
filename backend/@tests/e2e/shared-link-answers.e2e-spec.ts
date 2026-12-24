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
 * What a public file link answers, signed out. A missing and a wrong password
 * are told apart by their code, under the same status, and neither answer
 * carries anything of the file. A link cannot be given an end that has passed.
 */
describe('Shared link answers (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `shared-answers-${Date.now()}@example.com`;
  const linkPassword = 'open-sesame-42';
  const merchant = 'ACME Store - Wireless Buds';
  let owner: E2eAccount;
  let statementId: string;
  let token: string;

  const as = (method: 'get' | 'post' | 'put', url: string) =>
    request(app.getHttpServer())
      [method](url)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('x-workspace-id', owner.workspaceId);
  const visit = () => request(app.getHttpServer()).get(`/storage/shared/${token}`);
  const codeOf = (body: { error?: { code?: string }; code?: string }) => body.error?.code ?? body.code;
  const visits = async () =>
    (await dataSource.query('SELECT access_count FROM shared_links WHERE token = $1', [token]))[0]
      .access_count;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    owner = await registerAccount(app, email, 'Member One');

    const category = await as('post', '/categories')
      .send({ name: 'Gadgets', type: 'expense' })
      .expect(201);
    const statement = await as('post', '/statements/manual-expense')
      .field('categoryId', category.body.id)
      .field('amount', '12.30')
      .field('currency', 'USD')
      .field('merchant', merchant)
      .field('date', new Date().toISOString().slice(0, 10))
      .expect(201);
    statementId = statement.body.id;
    const link = await as('post', `/storage/files/${statementId}/share`)
      .send({ permission: 'download', password: linkPassword })
      .expect(201);
    token = link.body.token;
  }, 120_000);

  afterAll(async () => {
    if (dataSource) await deleteUserByEmail(dataSource, email);
    await app?.close();
  });

  it('tells a missing password from a wrong one, with the same status and nothing of the file', async () => {
    const before = await visits();

    const missing = await visit().expect(401);
    const wrong = await visit().set('x-share-password', 'not-the-password').expect(401);

    expect(codeOf(missing.body)).toBe('STORAGE_PASSWORD_REQUIRED');
    expect(codeOf(wrong.body)).toBe('STORAGE_PASSWORD_INVALID');
    for (const body of [missing.body, wrong.body]) {
      expect(body).not.toHaveProperty('statement');
      expect(body).not.toHaveProperty('transactions');
      expect(JSON.stringify(body)).not.toContain(merchant);
    }
    expect(await visits()).toBe(before);
  });

  it('opens with the right password', async () => {
    const page = await visit().set('x-share-password', linkPassword).expect(200);
    expect(page.body.transactions).toHaveLength(1);
  });

  it('refuses to create a link whose end has already passed', async () => {
    const res = await as('post', `/storage/files/${statementId}/share`)
      .send({ permission: 'view', expiresAt: new Date(Date.now() - 60_000).toISOString() })
      .expect(400);
    expect(codeOf(res.body)).toBe('STORAGE_SHARED_LINK_EXPIRY_PASSED');
  });

  it('creates a link with an end still ahead', async () => {
    const ahead = new Date(Date.now() + 86_400_000).toISOString();
    const res = await as('post', `/storage/files/${statementId}/share`)
      .send({ permission: 'view', expiresAt: ahead })
      .expect(201);
    expect(res.body.status).toBe('active');
  });

  it('refuses to move a link’s end into the past', async () => {
    const link = await as('post', `/storage/files/${statementId}/share`)
      .send({ permission: 'view' })
      .expect(201);

    const res = await as('put', `/storage/shares/${link.body.id}`)
      .send({ expiresAt: new Date(Date.now() - 60_000).toISOString() })
      .expect(400);
    expect(codeOf(res.body)).toBe('STORAGE_SHARED_LINK_EXPIRY_PASSED');
  });
});
