vi.mock('franc', () => ({
  franc: () => 'und',
}));

import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { deleteUserByEmail, e2eTestingModule } from './helpers/e2e-app';
import {
  BASE,
  DAY_A,
  type MoneyFixture,
  seedMoneyFixture,
  stubRateProviders,
} from './helpers/money-fixture';

/**
 * What the one balance must keep true wherever a row is booked: moving it between "no account"
 * and an account, or splitting it as a transfer, never moves the total.
 */
describe('The balance does not depend on where a row is booked (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let fixture: MoneyFixture;
  const email = `money-balance-${Date.now()}@example.com`;

  const total = async () => (await fixture.get('/dashboard')).snapshot.totalBalance as number;
  const insert = async (type: 'income' | 'expense', amount: number, walletId: string | null) => {
    const [row] = await dataSource.query(
      `INSERT INTO transactions
         (transaction_date, counterparty_name, payment_purpose, transaction_type, workspace_id,
          amount, ${type === 'income' ? 'credit' : 'debit'}, currency, wallet_id, is_verified)
       VALUES ($1, 'Example Payee', 'Invariant', $2, $3, $4, $4, $5, $6, true) RETURNING id`,
      [DAY_A, type, fixture.owner.workspaceId, amount, BASE, walletId],
    );
    return row.id as string;
  };
  const book = (id: string, walletId: string | null) =>
    dataSource.query('UPDATE transactions SET wallet_id = $1 WHERE id = $2', [walletId, id]);

  beforeAll(async () => {
    stubRateProviders();
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    fixture = await seedMoneyFixture(app, dataSource, email);
  });

  afterAll(async () => {
    if (dataSource && fixture) {
      await dataSource.query('DELETE FROM transactions WHERE workspace_id = $1', [
        fixture.owner.workspaceId,
      ]);
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('a row moved from no account into an account of its currency keeps the total', async () => {
    const before = await total();
    const id = await insert('expense', 25, null);
    expect(await total()).toBeCloseTo(before - 25, 10);

    await book(id, fixture.wallets.euro);
    expect(await total()).toBeCloseTo(before - 25, 10);

    await book(id, null);
    expect(await total()).toBeCloseTo(before - 25, 10);
  });

  it('a transfer between an account and no account moves nothing', async () => {
    const before = await total();
    const out = await insert('expense', 40, fixture.wallets.euro);
    const into = await insert('income', 40, null);
    expect(out).not.toBe(into);

    expect(await total()).toBeCloseTo(before, 10);
  });

  it('the total is what the accounts hold plus what no account holds', async () => {
    const summary = await fixture.get('/wallets/summary');
    const unassigned = await dataSource.query(
      `SELECT COALESCE(SUM(COALESCE(credit, 0) - COALESCE(debit, 0)), 0) AS net
         FROM transactions
        WHERE workspace_id = $1 AND wallet_id IS NULL AND currency = $2
          AND is_verified AND NOT is_duplicate AND NOT is_pending`,
      [fixture.owner.workspaceId, BASE],
    );
    // The fixture's one unassigned row in another currency is 0.40 of yen spent; the currency
    // without a rate is left out and named, so the total is what the accounts hold, the rows
    // booked to no account in euro, and that yen.
    const yen = -0.4;
    expect(summary.currency).toBe(BASE);
    expect(await total()).toBeCloseTo(
      summary.assets - summary.debts + Number(unassigned[0].net) + yen,
      2,
    );
  });

  it('a bank statement that states its closing balance counts once, not row by row', async () => {
    const before = await total();
    const [statement] = await dataSource.query(
      `INSERT INTO statements
         (user_id, file_name, file_path, file_type, file_size, file_hash, bank_name, status,
          currency, workspace_id, balance_end, statement_date_to, account_number)
       VALUES ($1, 'example.pdf', '/tmp/example.pdf', 'pdf', 1, md5(random()::text), 'other',
               'completed', $2, $3, 500, $4, 'EX-0001') RETURNING id`,
      [fixture.owner.userId, BASE, fixture.owner.workspaceId, DAY_A],
    );
    for (const amount of [120, 80]) {
      await dataSource.query(
        `INSERT INTO transactions
           (transaction_date, counterparty_name, payment_purpose, transaction_type, workspace_id,
            amount, debit, currency, statement_id, is_verified)
         VALUES ($1, 'Example Payee', 'Invariant', 'expense', $2, $3, $3, $4, $5, true)`,
        [DAY_A, fixture.owner.workspaceId, amount, BASE, statement.id],
      );
    }

    // Its two rows (200 spent) are inside the 500 the statement ends on.
    expect(await total()).toBeCloseTo(before + 500, 10);
  });
});
