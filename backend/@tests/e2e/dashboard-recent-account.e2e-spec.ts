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

  it('a row a receipt booked says so, and only for a receipt of its own workspace', async () => {
    const [{ id: transactionId }] = await dataSource.query(
      'SELECT id FROM transactions WHERE statement_id = $1',
      [statementId],
    );
    stranger = await registerAccount(app, strangerEmail, 'Member Two');
    const bookReceipt = (account: E2eAccount) =>
      dataSource.query(
        `INSERT INTO receipts (user_id, workspace_id, subject, sender, received_at, transaction_id)
         VALUES ($1, $2, 'Example receipt', 'receipts@example.com', now(), $3)`,
        [account.userId, account.workspaceId, transactionId],
      );

    await bookReceipt(stranger);
    expect(await recentSources()).toEqual([{ account: null, origin: 'file' }]);

    await bookReceipt(owner);
    expect(await recentSources()).toEqual([{ account: null, origin: 'receipt' }]);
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
});
