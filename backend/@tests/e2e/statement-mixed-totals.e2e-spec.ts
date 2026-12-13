import { randomUUID } from 'node:crypto';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { hideMixedTotals } from '../../src/modules/statements/helpers/mixed-totals';
import { deleteUserByEmail, e2eTestingModule, registerAccount } from './helpers/e2e-app';
import { stubRateProviders } from './helpers/money-fixture';

/**
 * A statement whose rows are in two currencies has no total anywhere it is read: its page, the
 * list, a write's answer, storage and a row's relation say null, no amount filter or amount search
 * finds it, and it sorts last. The stored sums stay as they were.
 */
describe('A mixed-currency statement has no total (e2e)', () => {
  const email = `mixed-totals-${Date.now()}@example.com`;
  let app: INestApplication;
  let dataSource: DataSource;
  let token: string;
  let workspaceId: string;
  let mixed: string;
  let small: string;
  let large: string;
  let categoryId: string;

  const call = (method: 'get' | 'post' | 'patch', url: string) =>
    request(app.getHttpServer())
      [method](url)
      .set('Authorization', `Bearer ${token}`)
      .set('x-workspace-id', workspaceId);
  const get = async (url: string) => (await call('get', url).expect(200)).body;

  async function statement(amount: string): Promise<string> {
    const created = await call('post', '/statements/manual-expense')
      .field('amount', amount)
      .field('currency', 'EUR')
      .field('merchant', 'ACME Store')
      .field('categoryId', categoryId)
      .field('date', '2026-03-10')
      .expect(201);
    return created.body.id;
  }

  beforeAll(async () => {
    stubRateProviders();
    const moduleRef: TestingModule = await (
      await e2eTestingModule({ imports: [AppModule] })
    ).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
    await app.init();
    dataSource = app.get(DataSource);
    const owner = await registerAccount(app, email, 'Member One');
    token = owner.token;
    workspaceId = owner.workspaceId;
    await call('patch', `/workspaces/${workspaceId}`).send({ currency: 'EUR' }).expect(200);

    const category = await call('post', '/categories')
      .send({ name: 'Groceries mixed', type: 'expense' })
      .expect(201);
    categoryId = category.body.id;

    mixed = await statement('50.00');
    small = await statement('10.00');
    large = await statement('900.00');
    await dataSource.query(
      `INSERT INTO transactions
         (transaction_date, counterparty_name, payment_purpose, transaction_type, workspace_id,
          statement_id, amount, debit, currency, is_verified)
       VALUES ('2026-03-11', 'ACME Store', 'Wireless Buds', 'expense', $1, $2, 25, 25, 'USD', true)`,
      [workspaceId, mixed],
    );
    await dataSource.query('UPDATE statements SET total_debit = 75 WHERE id = $1', [mixed]);
    // Their names are stamped with the clock, and "75" in one would answer `search=75`.
    await dataSource.query("UPDATE statements SET file_name = 'rows.csv' WHERE workspace_id = $1", [
      workspaceId,
    ]);
  });

  afterAll(async () => {
    await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  const noTotal = { totalDebit: null, totalCredit: null };
  const ids = async (query: string): Promise<string[]> =>
    (await get(`/statements?${query}`)).data.map((row: { id: string }) => row.id);
  const find = (rows: Array<{ id: string }>, id: string) => rows.find(row => row.id === id);

  it('says null on the list, its page and a write answer', async () => {
    const list = (await get('/statements')).data;
    expect(find(list, mixed)).toMatchObject(noTotal);
    expect(Number((find(list, small) as unknown as { totalDebit: string }).totalDebit)).toBe(10);

    // The page's contract states no totals at all.
    expect(await get(`/statements/${mixed}`)).not.toHaveProperty('totalDebit');

    const written = await call('patch', `/statements/${mixed}`)
      .send({ balanceStart: 100 })
      .expect(200);
    expect(written.body).toMatchObject(noTotal);
    const trashed = await call('post', `/statements/${mixed}/trash`).expect(200);
    expect(trashed.body.totalDebit ?? null).toBeNull();
    const restored = await call('post', `/statements/${mixed}/restore`).expect(201);
    expect(restored.body.statement ?? restored.body).not.toHaveProperty('totalDebit', '75.0000');
  });

  it('says null in storage, and a row read carries no totals', async () => {
    const files = await get('/storage/files');
    expect(find(files, mixed)).toMatchObject(noTotal);
    expect((await get(`/storage/files/${mixed}`)).statement).toMatchObject(noTotal);

    // The list of rows states nothing of their statement but its id.
    for (const row of (await get('/transactions?limit=50')).data) {
      expect(row).not.toHaveProperty('statement');
    }
  });

  it('is skipped by every amount filter and by the amount search', async () => {
    expect(await ids('amountMin=1')).toEqual(expect.arrayContaining([small, large]));
    expect(await ids('amountMin=1')).not.toContain(mixed);
    expect(await ids('amountMax=100000')).not.toContain(mixed);
    expect(await ids('billable=true')).not.toContain(mixed);
    expect(await ids('billable=false')).not.toContain(mixed);
    expect(await ids('search=75')).not.toContain(mixed);
    expect(await ids('search=900')).toContain(large);
  });

  it('sorts last by amount, with and without pages', async () => {
    expect(await ids('groupBy=amount')).toEqual([small, large, mixed]);
    expect(await ids('groupBy=amount&page=1&limit=2')).toEqual([small, large]);
    expect(await ids('groupBy=amount&page=2&limit=2')).toEqual([mixed]);
  });

  it('leaves JSON stored in a custom table as it was typed', async () => {
    const created = await call('post', '/custom-tables').send({ name: 'Notes' }).expect(201);
    const table = `/custom-tables/${created.body.id}`;
    const column = await call('post', `${table}/columns`).send({ title: 'Note' }).expect(201);
    // Cells shaped like a statement: an id that is no UUID, and a mixed statement's own.
    for (const id of ['abc', mixed]) {
      const cell = { id, totalDebit: 1, totalCredit: 1 };
      const row = await call('post', `${table}/rows`)
        .send({ data: { [column.body.key]: cell } })
        .expect(201);
      expect(row.body.data[column.body.key]).toEqual(cell);
    }
    const read = await get(`${table}/rows`);
    const rows = Array.isArray(read) ? read : (read.items ?? read.data);
    expect(rows.map((row: { data: Record<string, unknown> }) => row.data[column.body.key])).toEqual(
      ['abc', mixed].map(id => ({ id, totalDebit: 1, totalCredit: 1 })),
    );
  });

  it('takes totals only off the statements of the workspace that asks', async () => {
    const answer = () => ({ id: mixed, totalDebit: 75, totalCredit: 0 });
    const foreign = answer();
    await hideMixedTotals(dataSource.manager, randomUUID(), [foreign, { id: 'abc' }]);
    expect(foreign).toEqual(answer());
    const own = answer();
    await hideMixedTotals(dataSource.manager, workspaceId, [own]);
    expect(own).toMatchObject(noTotal);
  });

  it('keeps the stored sums', async () => {
    const [row] = await dataSource.query('SELECT total_debit FROM statements WHERE id = $1', [
      mixed,
    ]);
    expect(Number(row.total_debit)).toBe(75);
  });
});
