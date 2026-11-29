vi.mock('franc', () => ({
  franc: () => 'und',
}));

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
 * A file moved to the trash is gone for whoever holds a public link to it:
 * the page and the download answer as for a link that never existed. Taking
 * the file back out of the trash opens the link again.
 */
describe('Shared link to a file in the trash (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `shared-trash-${Date.now()}@example.com`;
  let owner: E2eAccount;
  let statementId: string;
  let token: string;

  const as = (method: 'get' | 'post', url: string) =>
    request(app.getHttpServer())
      [method](url)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('x-workspace-id', owner.workspaceId);
  const visit = (path = '') => request(app.getHttpServer()).get(`/storage/shared/${token}${path}`);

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
      .field('merchant', 'ACME Store - Wireless Buds')
      .field('date', new Date().toISOString().slice(0, 10))
      .expect(201);
    statementId = statement.body.id;
    const link = await as('post', `/storage/files/${statementId}/share`)
      .send({ permission: 'download' })
      .expect(201);
    token = link.body.token;
  }, 120_000);

  afterAll(async () => {
    if (dataSource) await deleteUserByEmail(dataSource, email);
    await app?.close();
  });

  it('opens the link while the file is in place', async () => {
    const page = await visit().expect(200);
    expect(page.body.canDownload).toBe(true);
  });

  it('answers not found for the page and the download once the file is in the trash', async () => {
    await as('post', `/storage/files/${statementId}/trash`).expect(201);
    const before = await dataSource.query('SELECT access_count FROM shared_links WHERE token = $1', [token]);

    const page = await visit().expect(404);
    expect(page.body.error?.code ?? page.body.code).toBe('STORAGE_SHARED_LINK_NOT_FOUND');
    await visit('/download').expect(404);

    const after = await dataSource.query('SELECT access_count FROM shared_links WHERE token = $1', [token]);
    expect(after[0].access_count).toBe(before[0].access_count);
  });

  it('opens the link again once the file is restored', async () => {
    await as('post', `/storage/files/${statementId}/trash/restore`).expect(201);
    await visit().expect(200);
  });
});
