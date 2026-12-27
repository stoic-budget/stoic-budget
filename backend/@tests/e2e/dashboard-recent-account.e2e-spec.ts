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

/** Recent transactions name the account a row sits in, not a masked placeholder. */
describe('Dashboard recent transactions account (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `dashboard-recent-account-${Date.now()}@example.com`;
  const strangerEmail = `dashboard-recent-stranger-${Date.now()}@example.com`;
  const ACCOUNT = 'ACME Business';
  const MOVED_TO = 'ACME Savings';
  let owner: E2eAccount;
  let statementId: string;
  let stranger: E2eAccount;
  let transactionId: string;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();
  type Source = { account: string | null; origin: string };
  const recentSources = async (): Promise<Source[]> => {
    const res = await as(request(server()).get('/dashboard?range=month')).expect(200);
    return (res.body.recentTransactions as Source[]).map(({ account, origin }) => ({
      account,
      origin,
    }));
  };
  const recentAccounts = async (): Promise<Array<string | null>> =>
    (await recentSources()).map(row => row.account);
  const recentOrigins = async (): Promise<string[]> =>
    (await recentSources()).map(row => row.origin);
  const addReceipt = (
    account: E2eAccount,
    { createdTransaction, trashed = false }: { createdTransaction: boolean | null; trashed?: boolean },
  ) =>
    dataSource.query(
      `INSERT INTO receipts
         (user_id, workspace_id, subject, sender, received_at, transaction_id, created_transaction, deleted_at)
       VALUES ($1, $2, 'Example receipt', 'receipts@example.com', now(), $3, $4,
               CASE WHEN $5::boolean THEN now() END)`,
      [account.userId, account.workspaceId, transactionId, createdTransaction, trashed],
    );
  const addWallet = async (name: string): Promise<string> => {
    const [wallet] = await dataSource.query(
      `INSERT INTO wallets (user_id, workspace_id, name, currency, initial_balance)
       SELECT user_id, workspace_id, $2, 'USD', 0 FROM statements WHERE id = $1 RETURNING id`,
      [statementId, name],
    );
    return wallet.id;
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, email, 'Member One');
    const categories = await as(request(server()).get('/categories?type=expense')).expect(200);
    const category = (categories.body as Array<{ id: string; parentId: string | null }>).find(
      item => !item.parentId,
    );
    await as(request(server()).post('/statements/manual-expense'))
      .field('amount', '12')
      .field('currency', 'USD')
      .field('merchant', 'ACME Store - Wireless Buds')
      .field('categoryId', category?.id ?? '')
      .field('date', new Date().toISOString().slice(0, 10))
      .expect(201);
    const [statement] = await dataSource.query('SELECT id FROM statements WHERE workspace_id = $1', [
      owner.workspaceId,
    ]);
    statementId = statement.id;
    [{ id: transactionId }] = await dataSource.query(
      'SELECT id FROM transactions WHERE statement_id = $1',
      [statementId],
    );
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
      await deleteUserByEmail(dataSource, strangerEmail);
    }
    await app.close();
  });

  it('a row typed in with no account names no bank: it is a manual entry', async () => {
    expect(await recentSources()).toEqual([{ account: null, origin: 'manual' }]);
  });

  it('a CSV no parser knows, with no account, names no bank: it is an imported file', async () => {
    // The parser stores the placeholder "Unknown" for a CSV without an account number.
    await dataSource.query(
      `UPDATE statements
          SET account_number = 'Unknown', bank_name = 'other',
              parsing_details = '{"detectedBy":"generic-csv"}'::jsonb
        WHERE id = $1`,
      [statementId],
    );

    expect(await recentSources()).toEqual([{ account: null, origin: 'file' }]);
  });

  it('a receipt on a row with a document never relabels it, attached or from before', async () => {
    stranger = await registerAccount(app, strangerEmail, 'Member Two');
    // Attached to the row afterwards (false), and approved before the column was kept (null).
    await addReceipt(owner, { createdTransaction: false });
    await addReceipt(owner, { createdTransaction: null });

    expect(await recentSources()).toEqual([{ account: null, origin: 'file' }]);
  });

  it('names the account the statement was attached to', async () => {
    await dataSource.query('UPDATE statements SET wallet_id = $2 WHERE id = $1', [
      statementId,
      await addWallet(ACCOUNT),
    ]);

    expect(await recentAccounts()).toEqual([ACCOUNT]);
  });

  it("never names another workspace's account, even when a row points at it", async () => {
    const [foreign] = await dataSource.query(
      `INSERT INTO wallets (user_id, workspace_id, name, currency, initial_balance)
       SELECT owner_id, id, 'Other Workspace Wallet', 'USD', 0 FROM workspaces WHERE id = $1 RETURNING id`,
      [stranger.workspaceId],
    );
    await dataSource.query('UPDATE transactions SET wallet_id = $2 WHERE statement_id = $1', [
      statementId,
      foreign.id,
    ]);

    expect(await recentAccounts()).toEqual([ACCOUNT]);
  });

  it("names the row's own account when it was moved out of the statement's", async () => {
    await dataSource.query('UPDATE transactions SET wallet_id = $2 WHERE statement_id = $1', [
      statementId,
      await addWallet(MOVED_TO),
    ]);

    expect(await recentAccounts()).toEqual([MOVED_TO]);
  });

  it('a row with no document is a receipt only when a live receipt of this workspace booked it', async () => {
    await dataSource.query('DELETE FROM receipts WHERE transaction_id = $1', [transactionId]);
    await dataSource.query('UPDATE transactions SET statement_id = NULL WHERE id = $1', [
      transactionId,
    ]);
    expect(await recentOrigins()).toEqual(['manual']);

    // Attached to the row, not what made it: the row stays what it was.
    await addReceipt(owner, { createdTransaction: false });
    expect(await recentOrigins()).toEqual(['manual']);
    // Another workspace's receipt pointing at the row.
    await addReceipt(stranger, { createdTransaction: true });
    expect(await recentOrigins()).toEqual(['manual']);
    // In the trash.
    await addReceipt(owner, { createdTransaction: true, trashed: true });
    expect(await recentOrigins()).toEqual(['manual']);

    // Approved before the column was kept: it may have booked the row, and counts.
    await addReceipt(owner, { createdTransaction: null });
    expect(await recentOrigins()).toEqual(['receipt']);
    await dataSource.query(
      'DELETE FROM receipts WHERE transaction_id = $1 AND created_transaction IS NULL',
      [transactionId],
    );
    expect(await recentOrigins()).toEqual(['manual']);

    await addReceipt(owner, { createdTransaction: true });
    expect(await recentOrigins()).toEqual(['receipt']);
  });

  it("a transfer's fee row and a crypto row say what they are", async () => {
    // A fee row points at the leg it was taken from; any row of the workspace will do here.
    await dataSource.query('UPDATE transactions SET transfer_fee_of_id = id WHERE id = $1', [
      transactionId,
    ]);
    expect(await recentOrigins()).toEqual(['fee']);

    const [wallet] = await dataSource.query(
      `INSERT INTO crypto_wallets (workspace_id, address) VALUES ($1, '0xexample') RETURNING id`,
      [owner.workspaceId],
    );
    await dataSource.query(
      'UPDATE transactions SET crypto_wallet_id = $2, counts_as_flow = true WHERE id = $1',
      [transactionId, wallet.id],
    );
    expect(await recentOrigins()).toEqual(['crypto']);
  });

  it('every part of a row a receipt booked reads "Receipt" once it is split', async () => {
    await dataSource.query(
      `UPDATE transactions
          SET crypto_wallet_id = NULL, counts_as_flow = false, transfer_fee_of_id = NULL
        WHERE id = $1`,
      [transactionId],
    );
    expect(await recentOrigins()).toEqual(['receipt']);

    await as(request(server()).post(`/transactions/${transactionId}/split`))
      .send({ parts: [{ amount: 7 }, { amount: 5 }] })
      .expect(200);

    expect(await recentOrigins()).toEqual(['receipt', 'receipt']);
  });

  it('a part is a receipt by a booked sibling the card does not list, and only by a live one of this workspace', async () => {
    const [{ split_group_id: group }] = await dataSource.query(
      'SELECT split_group_id FROM transactions WHERE id = $1',
      [transactionId],
    );
    // The part the receipt points at leaves the card; its sibling stays.
    await dataSource.query('UPDATE transactions SET is_verified = false WHERE id = $1', [
      transactionId,
    ]);
    const setReceipt = (createdTransaction: boolean, trashed: boolean) =>
      dataSource.query(
        `UPDATE receipts SET created_transaction = $3, deleted_at = CASE WHEN $4::boolean THEN now() END
          WHERE transaction_id = $1 AND workspace_id = $2`,
        [transactionId, owner.workspaceId, createdTransaction, trashed],
      );
    await dataSource.query(
      'DELETE FROM receipts WHERE transaction_id = $1 AND created_transaction IS NOT TRUE',
      [transactionId],
    );
    expect(await recentOrigins()).toEqual(['receipt']);

    await setReceipt(false, false);
    expect(await recentOrigins()).toEqual(['manual']);
    await setReceipt(true, true);
    expect(await recentOrigins()).toEqual(['manual']);

    // Another workspace's row in the same group, booked there, and a receipt here that points
    // at it: the group is this workspace's rows only.
    const asStranger = (req: request.Test) =>
      req.set('Authorization', `Bearer ${stranger.token}`).set('x-workspace-id', stranger.workspaceId);
    const theirCategories = await asStranger(request(server()).get('/categories?type=expense')).expect(
      200,
    );
    const theirCategory = (theirCategories.body as Array<{ id: string; parentId: string | null }>).find(
      item => !item.parentId,
    );
    await asStranger(request(server()).post('/statements/manual-expense'))
      .field('categoryId', theirCategory?.id ?? '')
      .field('amount', '3')
      .field('currency', 'USD')
      .field('merchant', 'ACME Other Shop')
      .field('date', new Date().toISOString().slice(0, 10))
      .expect(201);
    const [{ id: foreignRow }] = await dataSource.query(
      'SELECT id FROM transactions WHERE workspace_id = $1',
      [stranger.workspaceId],
    );
    await dataSource.query(
      'UPDATE transactions SET statement_id = NULL, split_group_id = $2 WHERE id = $1',
      [foreignRow, group],
    );
    for (const account of [stranger, owner]) {
      await dataSource.query(
        `INSERT INTO receipts (user_id, workspace_id, subject, sender, received_at, transaction_id, created_transaction)
         VALUES ($1, $2, 'Example receipt', 'receipts@example.com', now(), $3, true)`,
        [account.userId, account.workspaceId, foreignRow],
      );
    }
    expect(await recentOrigins()).toEqual(['manual']);
  });
});
