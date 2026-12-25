import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { LedgerSyncService } from '../../src/modules/ledger/ledger-sync.service';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * A statement held as possibly misread (`needs_review`) promises on its page
 * that it stays out of every figure until someone confirms the discrepancy
 * (#1770). However a row on it gets confirmed (a Review row, a bulk edit, or
 * before the hold was kept), it counts nowhere, the ledger included, until
 * "Confirm discrepancy"; from then on it counts.
 */
describe('Rows of a statement held for a check (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `held-counts-${Date.now()}@example.com`;
  let owner: E2eAccount;
  let categoryId: string;
  let currency: string;
  const year = 2024;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, email, 'Member One');
    const categories = await as(request(server()).get('/categories?type=expense')).expect(200);
    categoryId = categories.body[0].id;
    [{ currency }] = await dataSource.query('SELECT currency FROM workspaces WHERE id = $1', [
      owner.workspaceId,
    ]);
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  /** A held statement with one categorised spending row, in a month of its own. */
  async function heldRow(month: number, amount: number, verified = false) {
    const [statement] = await dataSource.query(
      `INSERT INTO statements
         (user_id, workspace_id, file_name, file_path, file_type, file_size, file_hash, bank_name, status, currency)
       VALUES ($1, $2, 'bank.xlsx', '/dev/null', 'xlsx', 1, md5(random()::text), 'other', 'needs_review', $3)
       RETURNING id`,
      [owner.userId, owner.workspaceId, currency],
    );
    const [row] = await dataSource.query(
      `INSERT INTO transactions
         (transaction_date, counterparty_name, payment_purpose, transaction_type, workspace_id,
          statement_id, amount, debit, currency, is_verified, category_id, category_source)
       VALUES ($1, 'ACME Store', 'ACME Store', 'expense', $2, $3, $4, $4, $5, $6, $7, 'rule')
       RETURNING id`,
      [
        `${year}-${String(month).padStart(2, '0')}-14`,
        owner.workspaceId,
        statement.id,
        amount,
        currency,
        verified,
        categoryId,
      ],
    );
    return { statementId: statement.id as string, rowId: row.id as string };
  }

  const expenseIn = async (month: number): Promise<number> =>
    (await as(request(server()).get(`/reports/monthly?year=${year}&month=${month}`)).expect(200))
      .body.comparison.currentPeriod.expense;
  const isVerified = async (rowId: string): Promise<boolean> =>
    (await dataSource.query('SELECT is_verified FROM transactions WHERE id = $1', [rowId]))[0]
      .is_verified;

  it('a row approved in Review is confirmed but stays out of reports', async () => {
    const amount = 101;
    const { rowId } = await heldRow(1, amount);

    await as(request(server()).post('/review-inbox/transactions/approve'))
      .send({ ids: [rowId] })
      .expect(200);

    expect(await isVerified(rowId)).toBe(true);
    expect(await expenseIn(1)).toBe(0);
  });

  it('a row confirmed by editing it stays out of reports', async () => {
    const { rowId } = await heldRow(2, 202);

    await as(request(server()).put(`/transactions/${rowId}`))
      .send({ isVerified: true })
      .expect(200);

    expect(await isVerified(rowId)).toBe(true);
    expect(await expenseIn(2)).toBe(0);
  });

  it('a row confirmed by a bulk edit stays out of reports', async () => {
    const { rowId } = await heldRow(3, 303);

    await as(request(server()).post('/transactions/bulk-update'))
      .send({ items: [{ id: rowId, updates: { isVerified: true } }] })
      .expect(res => expect(res.status).toBeLessThan(300));

    expect(await isVerified(rowId)).toBe(true);
    expect(await expenseIn(3)).toBe(0);
  });

  it('a row confirmed before the hold was kept counts only once the discrepancy is confirmed', async () => {
    const amount = 404;
    const { statementId } = await heldRow(4, amount, true);

    expect(await expenseIn(4)).toBe(0);

    await as(request(server()).post(`/statements/${statementId}/confirm-balance`)).expect(
      res => expect(res.status).toBeLessThan(300),
    );

    expect(await expenseIn(4)).toBe(amount);
  });

  it('the ledger books a held statement’s confirmed row only after the discrepancy is confirmed', async () => {
    const { statementId, rowId } = await heldRow(5, 55, true);
    await as(request(server()).put('/ledger/settings'))
      .send({ baseCurrency: currency })
      .expect(200);
    const ledger = app.get(LedgerSyncService);
    const postedEntries = async (): Promise<number> =>
      Number(
        (
          await dataSource.query(
            `SELECT count(*) AS n FROM journal_entries
              WHERE workspace_id = $1 AND source_transaction_id = $2
                AND status = 'posted' AND reversal_of_id IS NULL
                AND id NOT IN (SELECT reversal_of_id FROM journal_entries
                                WHERE workspace_id = $1 AND reversal_of_id IS NOT NULL)`,
            [owner.workspaceId, rowId],
          )
        )[0].n,
      );

    await ledger.syncWorkspace(owner.workspaceId, { force: true });
    expect(await postedEntries()).toBe(0);

    await as(request(server()).post(`/statements/${statementId}/confirm-balance`)).expect(
      res => expect(res.status).toBeLessThan(300),
    );
    await ledger.syncWorkspace(owner.workspaceId, { force: true });

    expect(await postedEntries()).toBe(1);
  });
});
