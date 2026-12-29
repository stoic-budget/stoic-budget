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
 * A category name is taken whatever its case, as with payees and tags: the
 * import matches names without case, so "acme repairs" beside "ACME Repairs"
 * would be a second category that no import ever fills.
 */
describe('Category name case (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `category-name-case-${Date.now()}@example.com`;
  let owner: E2eAccount;
  const name = 'ACME Repairs';

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();
  const create = (body: { name: string; type: string }) =>
    as(request(server()).post('/categories')).send(body);

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, email, 'Category Case Owner');
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('refuses a new category whose name differs only in case', async () => {
    await create({ name, type: 'expense' }).expect(201);
    await create({ name: name.toLowerCase(), type: 'expense' }).expect(409);
    await create({ name: name.toUpperCase(), type: 'expense' }).expect(409);
  });

  it('still allows the same name for the other type', async () => {
    await create({ name: name.toLowerCase(), type: 'income' }).expect(201);
  });

  it('refuses a rename onto another category name in another case', async () => {
    const other = await create({ name: 'ACME Supplies', type: 'expense' }).expect(201);
    await as(request(server()).put(`/categories/${other.body.id}`))
      .send({ name: name.toUpperCase() })
      .expect(409);
  });

  it('lets a category change the case of its own name', async () => {
    const list = await as(request(server()).get('/categories?type=expense')).expect(200);
    const own = list.body.find((category: { name: string }) => category.name === name);
    const renamed = await as(request(server()).put(`/categories/${own.id}`))
      .send({ name: 'Acme Repairs' })
      .expect(200);
    expect(renamed.body.name).toBe('Acme Repairs');
  });
});
