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
 * Deleting a category a manual expense used (#1692) clears it on the expense, as on any row;
 * one with subcategories is refused with their names, for a delete and a merge alike (#1727).
 */
describe('Deleting a category (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = [`delete-cat-a-${stamp}@example.com`, `delete-cat-b-${stamp}@example.com`];
  let owner: E2eAccount;
  let stranger: E2eAccount;
  const server = () => app.getHttpServer();
  const as = (account: E2eAccount, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', account.workspaceId);
  const category = async (account: E2eAccount, name: string, parentId?: string) =>
    (
      await as(account, request(server()).post('/categories'))
        .send({ name, type: 'expense', ...(parentId ? { parentId } : {}) })
        .expect(201)
    ).body.id as string;
  const manualExpense = async (account: E2eAccount, categoryId: string, merchant: string) =>
    (
      await as(account, request(server()).post('/statements/manual-expense'))
        .field('amount', '50.00')
        .field('currency', 'USD')
        .field('merchant', merchant)
        .field('categoryId', categoryId)
        .field('date', '2026-12-10')
        .expect(201)
    ).body.id as string;
  const categoryOf = async (table: 'statements' | 'transactions', column: string, id: string) =>
    (await dataSource.query(`SELECT category_id FROM ${table} WHERE ${column} = $1`, [id]))[0]
      ?.category_id ?? null;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, emails[0], 'Member One');
    stranger = await registerAccount(app, emails[1], 'Member Two');
  });

  afterAll(async () => {
    for (const email of emails) await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  it('deletes a category a manual expense used, and leaves the expense without one', async () => {
    const hobbies = await category(owner, 'Hobbies');
    const kept = await manualExpense(owner, hobbies, 'ACME Crafts');
    // One in the trash holds the category too.
    const trashed = await manualExpense(owner, hobbies, 'ACME Paints');
    await dataSource.query('UPDATE statements SET deleted_at = now() WHERE id = $1', [trashed]);
    // Another workspace's expense in its own category of the same name stays as it was.
    const theirs = await category(stranger, 'Hobbies');
    const theirStatement = await manualExpense(stranger, theirs, 'ACME Crafts');

    await as(owner, request(server()).delete(`/categories/${hobbies}`)).expect(200);

    await as(owner, request(server()).get(`/categories/${hobbies}`)).expect(404);
    for (const statement of [kept, trashed]) {
      expect(await categoryOf('statements', 'id', statement)).toBeNull();
      expect(await categoryOf('transactions', 'statement_id', statement)).toBeNull();
    }
    expect(await categoryOf('statements', 'id', theirStatement)).toBe(theirs);
    expect(await categoryOf('transactions', 'statement_id', theirStatement)).toBe(theirs);
  });

  it('refuses to delete or merge a category with subcategories, naming them', async () => {
    const parent = await category(owner, 'Hobbies Parent');
    await category(owner, 'Hobbies Child', parent);
    const child = await category(owner, 'Hobbies Other Child', parent);
    const crafts = await category(owner, 'Craft Supplies');

    const deleted = await as(owner, request(server()).delete(`/categories/${parent}`)).expect(409);
    expect(deleted.body.error).toMatchObject({
      code: 'CATEGORY_HAS_SUBCATEGORIES',
      params: { name: 'Hobbies Parent', names: 'Hobbies Child, Hobbies Other Child' },
    });
    const merged = await as(owner, request(server()).post(`/categories/${parent}/merge`))
      .send({ intoId: crafts })
      .expect(409);
    expect(merged.body.error.code).toBe('CATEGORY_HAS_SUBCATEGORIES');
    await as(owner, request(server()).get(`/categories/${parent}/merge-preview?intoId=${crafts}`))
      .expect(409);
    await as(owner, request(server()).get(`/categories/${parent}`)).expect(200);

    // Once its subcategories are gone, it deletes.
    await as(owner, request(server()).post(`/categories/${child}/merge`))
      .send({ intoId: crafts })
      .expect(201);
    const [{ id: last }] = await dataSource.query(
      'SELECT id FROM categories WHERE workspace_id = $1 AND parent_id = $2',
      [owner.workspaceId, parent],
    );
    await as(owner, request(server()).delete(`/categories/${last}`)).expect(200);
    await as(owner, request(server()).delete(`/categories/${parent}`)).expect(200);
  });
});
