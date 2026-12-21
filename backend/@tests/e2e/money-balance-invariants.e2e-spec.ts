import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { deleteUserByEmail, e2eTestingModule } from './helpers/e2e-app';
import {
  BASE,
  DAY_A,
  DAY_B,
  type MoneyFixture,
  seedMoneyFixture,
  UNRATED,
  UNRATED_MONTH,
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
    // The fixture holds a currency with no rate, which makes the total a dash; the invariants need a figure.
    await fixture.post('/exchange-rates/manual', {
      from: UNRATED,
      to: BASE,
      rate: 0.5,
      date: `${UNRATED_MONTH}-01`,
    });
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

  it('the dashboard, the wallets and net worth give the one total', async () => {
    const summary = await fixture.get('/wallets/summary');
    const netWorth = await fixture.get('/reports/net-worth?range=90d');
    const dashboardTotal = await total();

    expect(summary.currency).toBe(BASE);
    expect(dashboardTotal).toBeCloseTo(summary.assets - summary.debts, 2);
    expect(dashboardTotal).toBeCloseTo(netWorth.current, 2);
  });

  it('a bank statement that states its closing balance counts once, not row by row', async () => {
    const before = await total();
    const netBefore = (await fixture.get('/reports/net-worth?range=90d')).current;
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
    const netWorth = await fixture.get('/reports/net-worth?range=90d');
    expect(netWorth.current).toBeCloseTo(netBefore + 500, 10);

    // Decided by default: once one row of the statement is in an account, the statement no longer
    // stands for a bank no account holds. Its closing balance leaves, its other row counts as
    // a sum, and the moved row counts through the account, so nothing is counted twice.
    const euro = fixture.wallets.euro;
    await dataSource.query(
      `UPDATE transactions SET wallet_id = $1 WHERE statement_id = $2 AND debit = 120`,
      [euro, statement.id],
    );
    expect(await total()).toBeCloseTo(before - 200, 10);
  });

  it('an earlier statement of the same bank without a closing balance is inside the later one', async () => {
    const before = await total();
    const add = async (balanceEnd: number | null, day: string, amount: number) => {
      const [statement] = await dataSource.query(
        `INSERT INTO statements
           (user_id, file_name, file_path, file_type, file_size, file_hash, bank_name, status,
            currency, workspace_id, balance_end, statement_date_to, account_number)
         VALUES ($1, 'example.pdf', '/tmp/example.pdf', 'pdf', 1, md5(random()::text), 'other',
                 'completed', $2, $3, $4, $5, 'EX-0002') RETURNING id`,
        [fixture.owner.userId, BASE, fixture.owner.workspaceId, balanceEnd, day],
      );
      await dataSource.query(
        `INSERT INTO transactions
           (transaction_date, counterparty_name, payment_purpose, transaction_type, workspace_id,
            amount, debit, currency, statement_id, is_verified)
         VALUES ($1, 'Example Payee', 'Invariant', 'expense', $2, $3, $3, $4, $5, true)`,
        [day, fixture.owner.workspaceId, amount, BASE, statement.id],
      );
    };
    await add(null, DAY_A, 300);
    // One statement of the same bank account ends on 500 a day later: the 300 is inside it.
    await add(500, DAY_B, 100);

    expect(await total()).toBeCloseTo(before + 500, 10);
  });

  it('a closing balance with no account number does not swallow the hand-entered rows', async () => {
    const before = await total();
    const insert = async (balanceEnd: number | null, day: string, amount: number) => {
      const [statement] = await dataSource.query(
        `INSERT INTO statements
           (user_id, file_name, file_path, file_type, file_size, file_hash, bank_name, status,
            currency, workspace_id, balance_end, statement_date_to)
         VALUES ($1, 'example.pdf', '/tmp/example.pdf', 'pdf', 1, md5(random()::text), 'other',
                 'completed', $2, $3, $4, $5) RETURNING id`,
        [fixture.owner.userId, BASE, fixture.owner.workspaceId, balanceEnd, day],
      );
      await dataSource.query(
        `INSERT INTO transactions
           (transaction_date, counterparty_name, payment_purpose, transaction_type, workspace_id,
            amount, debit, currency, statement_id, is_verified)
         VALUES ($1, 'Example Payee', 'Invariant', 'expense', $2, $3, $3, $4, $5, true)`,
        [day, fixture.owner.workspaceId, amount, BASE, statement.id],
      );
    };
    // A hand-entered expense (no account number, no closing balance) and a statement that
    // ends on 500 a day later and names no account: the 500 does not contain the 40.
    await insert(null, DAY_A, 40);
    await insert(500, DAY_B, 100);

    expect(await total()).toBeCloseTo(before - 40 + 500, 10);
  });

  it('a crypto wallet row is the crypto line\'s money: no cash total moves, and the sheet still balances', async () => {
    const figures = async () => {
      const summary = await fixture.get('/wallets/summary');
      const netWorth = await fixture.get('/reports/net-worth?range=90d');
      const sheet = await fixture.get('/reports/balance/sheet');
      return {
        total: await total(),
        outside: summary.outsideAccounts,
        current: netWorth.current,
        history: netWorth.series,
        assets: sheet.assets.total,
        difference: sheet.difference,
      };
    };
    const before = await figures();
    const [wallet] = await dataSource.query(
      `INSERT INTO crypto_wallets (workspace_id, address) VALUES ($1, '0xabc') RETURNING id`,
      [fixture.owner.workspaceId],
    );
    const received = await insert('income', 700, null);
    const sent = await insert('expense', 300, null);
    // Counted as spending by hand (a payment made in crypto): still not cash.
    await dataSource.query(
      'UPDATE transactions SET crypto_wallet_id = $1, counts_as_flow = (id = $3) WHERE id IN ($2, $3)',
      [wallet.id, received, sent],
    );

    expect(await figures()).toEqual(before);

    // Booked to an account as well, it is that account's money.
    await book(sent, fixture.wallets.euro);
    expect(await total()).toBeCloseTo(before.total - 300, 10);
    await dataSource.query('DELETE FROM transactions WHERE id IN ($1, $2)', [received, sent]);
  });

  it('the sheet still balances with a card and a loan that opened in debt', async () => {
    for (const [name, initialBalance, type] of [
      ['Example Card', -300, 'credit_card'],
      ['Example Loan', -2000, 'loan'],
    ] as const) {
      await fixture
        .as(request(app.getHttpServer()).post('/wallets'))
        .send({ name, currency: BASE, initialBalance, type })
        .expect(201);
    }
    const sheet = await fixture.get('/reports/balance/sheet');

    expect(sheet.isBalanced).toBe(true);
    expect(sheet.assets.total).toBeCloseTo(sheet.liabilities.total, 2);
  });
});
