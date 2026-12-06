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
});
