import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { deleteUserByEmail, e2eTestingModule, registerAccount } from './helpers/e2e-app';
import { stubRateProviders } from './helpers/money-fixture';

type ListedStatement = {
  id: string;
  totalDebit: string | number | null;
  totalTransactions: number;
  categoryId: string | null;
  category: { id: string; name: string } | null;
};

/**
 * The Statements list says what the rows say now: a row's new amount moves the
 * statement's total and its row count (#1722), and a statement of one row shows
 * that row's category, also after the row moves to another one (#1723). A
 * category picked for such a statement from the list lands on its row.
 */
describe('The Statements list follows edits of its rows (e2e)', () => {
  const email = `list-follows-edits-${Date.now()}@example.com`;
  const otherEmail = `list-follows-edits-other-${Date.now()}@example.com`;
  let otherToken: string;
  let otherUserId: string;
  let app: INestApplication;
  let dataSource: DataSource;
  let token: string;
  let workspaceId: string;
  const categories: Record<'office' | 'shopping' | 'gadgets', string> = {
    office: '',
    shopping: '',
    gadgets: '',
  };

  const callAs = (bearer: () => string) => (method: 'get' | 'post' | 'put' | 'patch', url: string) =>
    request(app.getHttpServer())
      [method](url)
      .set('Authorization', `Bearer ${bearer()}`)
      .set('x-workspace-id', workspaceId);
  const call = callAs(() => token);
  /** Member Two of the same workspace, who may read it. */
  const other = callAs(() => otherToken);

  async function manualEntry(merchant: string, amount: string, categoryId: string) {
    const created = await call('post', '/statements/manual-expense')
      .field('amount', amount)
      .field('currency', 'USD')
      .field('merchant', merchant)
      .field('categoryId', categoryId)
      .field('date', '2026-03-10')
      .expect(201);
    const statementId: string = created.body.id;
    return { statementId, rowId: (await rowIds(statementId))[0] };
  }

  async function rowIds(statementId: string): Promise<string[]> {
    const rows: Array<{ id: string }> = await dataSource.query(
      'SELECT id FROM transactions WHERE workspace_id = $1 AND statement_id = $2 ORDER BY created_at, id',
      [workspaceId, statementId],
    );
    return rows.map(row => row.id);
  }

  async function listed(statementId: string, as = call): Promise<ListedStatement> {
    const list = (await as('get', '/statements').expect(200)).body.data as ListedStatement[];
    const found = list.find(row => row.id === statementId);
    if (!found) throw new Error(`statement ${statementId} is not on the list`);
    return found;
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
    await call('patch', `/workspaces/${workspaceId}`).send({ currency: 'USD' }).expect(200);
    const second = await registerAccount(app, otherEmail, 'Member Two');
    otherToken = second.token;
    otherUserId = second.userId;
    await dataSource.query(
      `INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'viewer')`,
      [workspaceId, otherUserId],
    );
    for (const [key, name] of [
      ['office', 'Office example'],
      ['shopping', 'Shopping example'],
      ['gadgets', 'Gadgets example'],
    ] as const) {
      categories[key] = (
        await call('post', '/categories').send({ name, type: 'expense' }).expect(201)
      ).body.id;
    }
  });

  afterAll(async () => {
    await dataSource.query('DELETE FROM workspace_members WHERE user_id = $1 AND workspace_id = $2', [
      otherUserId,
      workspaceId,
    ]);
    await deleteUserByEmail(dataSource, otherEmail);
    await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  it("shows a row's new amount as the statement's total (#1722)", async () => {
    const { statementId, rowId } = await manualEntry(
      'Pet Example Store',
      '15.00',
      categories.shopping,
    );
    expect(Number((await listed(statementId)).totalDebit)).toBe(15);

    await call('put', `/transactions/${rowId}`).send({ debit: 25 }).expect(200);

    expect(Number((await listed(statementId)).totalDebit)).toBe(25);
  });

  it('recounts a statement of several rows after a bulk edit (#1722)', async () => {
    const { statementId } = await manualEntry('City Power Utility', '85.25', categories.office);
    // A second row of the same document, as an uploaded file holds several.
    await dataSource.query(
      `INSERT INTO transactions
         (transaction_date, counterparty_name, payment_purpose, transaction_type, workspace_id,
          statement_id, amount, debit, currency, is_verified)
       VALUES ('2026-03-11', 'ACME Store', 'Wireless Buds', 'expense', $1, $2, 20, 20, 'USD', true)`,
      [workspaceId, statementId],
    );
    await dataSource.query(
      'UPDATE statements SET total_debit = 105.25, total_transactions = 2 WHERE id = $1',
      [statementId],
    );
    const [utility] = await rowIds(statementId);

    await call('post', '/transactions/bulk-update')
      .send({ items: [{ id: utility, updates: { debit: 95.25 } }] })
      .expect(200);

    const after = await listed(statementId);
    expect(Number(after.totalDebit)).toBe(115.25);
    expect(after.totalTransactions).toBe(2);
  });

  it("shows a manual entry under its row's new category (#1723)", async () => {
    const { statementId, rowId } = await manualEntry(
      'Stationery Example Shop',
      '12.00',
      categories.office,
    );
    expect((await listed(statementId)).category?.name).toBe('Office example');

    await call('put', `/transactions/${rowId}`)
      .send({ categoryId: categories.shopping })
      .expect(200);

    const after = await listed(statementId);
    expect(after.category?.name).toBe('Shopping example');
    expect(after.categoryId).toBe(categories.shopping);
  });

  it('counts the parts of a split entry, and one row again after unsplit (#1722, #1723)', async () => {
    const { statementId, rowId } = await manualEntry('ACME Gadgets', '60.00', categories.gadgets);

    await call('post', `/transactions/${rowId}/split`)
      .send({
        parts: [
          { amount: 40, categoryId: categories.gadgets },
          { amount: 20, categoryId: categories.shopping },
        ],
      })
      .expect(200);

    // Two rows: the list says how their categories stand, not one of them.
    const split = await listed(statementId);
    expect(split.totalTransactions).toBe(2);
    expect(Number(split.totalDebit)).toBe(60);

    await call('post', `/transactions/${rowId}/unsplit`).expect(200);

    const merged = await listed(statementId);
    expect(merged.totalTransactions).toBe(1);
    expect(Number(merged.totalDebit)).toBe(60);
    expect(merged.category?.name).toBe('Gadgets example');
  });

  it('puts a category picked on the list onto the row of a one-row statement', async () => {
    const { statementId, rowId } = await manualEntry('ACME Store', '9.00', categories.office);

    await call('patch', `/storage/files/${statementId}/category`)
      .send({ categoryId: categories.gadgets })
      .expect(200);

    const row = (await call('get', `/transactions/${rowId}`).expect(200)).body;
    expect(row.categoryId).toBe(categories.gadgets);
    expect((await listed(statementId)).category?.name).toBe('Gadgets example');
  });

  it('answers more parallel list picks than the database pool has connections', async () => {
    // The pool holds 10. Each pick holds one for its DB transaction; one more inside it
    // and ten picks at once waited on each other for good, with the API stuck behind them.
    const PICKS = 14;
    const entries: Array<{ statementId: string; rowId: string }> = [];
    for (let index = 0; index < PICKS; index += 1) {
      entries.push(await manualEntry(`ACME Store ${index}`, '3.00', categories.office));
    }

    let timer: NodeJS.Timeout | undefined;
    const stuck = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('the parallel picks are still waiting')), 20_000);
    });
    const answers = await Promise.race([
      Promise.all(
        entries.map(({ statementId }) =>
          call('patch', `/storage/files/${statementId}/category`).send({
            categoryId: categories.gadgets,
          }),
        ),
      ),
      stuck,
    ]).finally(() => clearTimeout(timer));

    expect(answers.map(answer => answer.status)).toEqual(entries.map(() => 200));
    const rows: Array<{ category_id: string }> = await dataSource.query(
      'SELECT category_id FROM transactions WHERE workspace_id = $1 AND id = ANY($2)',
      [workspaceId, entries.map(entry => entry.rowId)],
    );
    expect(rows.map(row => row.category_id)).toEqual(entries.map(() => categories.gadgets));
    // And the API still answers something else.
    await call('get', '/categories').expect(200);
  }, 90_000);

  it("leaves the rows of a statement with several alone when the list's category is picked (must not move them)", async () => {
    const { statementId } = await manualEntry('ACME Market', '5.00', categories.office);
    await dataSource.query(
      `INSERT INTO transactions
         (transaction_date, counterparty_name, payment_purpose, transaction_type, workspace_id,
          statement_id, amount, debit, currency, is_verified, category_id)
       VALUES ('2026-03-11', 'ACME Market', 'Bread', 'expense', $1, $2, 3, 3, 'USD', true, $3)`,
      [workspaceId, statementId, categories.office],
    );

    await call('patch', `/storage/files/${statementId}/category`)
      .send({ categoryId: categories.gadgets })
      .expect(200);

    const rows: Array<{ category_id: string }> = await dataSource.query(
      'SELECT category_id FROM transactions WHERE workspace_id = $1 AND statement_id = $2',
      [workspaceId, statementId],
    );
    expect(rows.map(row => row.category_id)).toEqual([categories.office, categories.office]);
  });

  /** A manual entry of Member One's, hidden from the other members. */
  async function privateEntry(merchant: string) {
    const entry = await manualEntry(merchant, '30.00', categories.office);
    // The row is its owner's: only an owner may hide one.
    await dataSource.query(
      `UPDATE transactions SET owner_member_id =
         (SELECT id FROM workspace_members WHERE workspace_id = $1 AND role <> 'viewer' LIMIT 1)
       WHERE id = $2`,
      [workspaceId, entry.rowId],
    );
    await call('put', `/transactions/${entry.rowId}`).send({ isPrivate: true }).expect(200);
    return entry;
  }

  it('no longer shows the category a manual entry had before it was made private', async () => {
    const { statementId } = await privateEntry('ACME Clinic');

    expect((await listed(statementId)).category?.name).toBe('Private');
    expect((await listed(statementId, other)).category?.name).toBe('Private');
  });

  it("shows another member's private entry as Private, whatever its owner filed it under", async () => {
    const { statementId, rowId } = await privateEntry('ACME Pharmacy');
    // Its owner files the hidden row under a real category from the row itself.
    await call('put', `/transactions/${rowId}`).send({ categoryId: categories.shopping }).expect(200);

    expect((await listed(statementId, other)).category?.name).toBe('Private');
  });

  it('keeps a private entry Private when its owner picks a category on the list, and files it there once shown', async () => {
    const { statementId, rowId } = await privateEntry('ACME Optician');

    await call('patch', `/storage/files/${statementId}/category`)
      .send({ categoryId: categories.gadgets })
      .expect(200);

    expect((await listed(statementId, other)).category?.name).toBe('Private');
    await call('put', `/transactions/${rowId}`).send({ isPrivate: false }).expect(200);
    const row = (await call('get', `/transactions/${rowId}`).expect(200)).body;
    expect(row.categoryId).toBe(categories.gadgets);
    expect((await listed(statementId, other)).category?.name).toBe('Gadgets example');
  });
});
