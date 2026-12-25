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
    expect((await figures()).difference).toBeCloseTo(before.difference, 10);
    await dataSource.query('DELETE FROM transactions WHERE id IN ($1, $2)', [received, sent]);
  });

  it('coins bought from the bank or cashed out to it are neither spending nor saving', async () => {
    const read = async () => {
      const netWorth = await fixture.get('/reports/net-worth?range=90d');
      const kind = (name: string) =>
        netWorth.attribution.byKind.find((row: { kind: string }) => row.kind === name)?.amount ?? 0;
      return { current: netWorth.current, savings: netWorth.savings, money: kind('money'), revaluation: kind('revaluation') };
    };
    const { workspaceId } = fixture.owner;
    const [wallet] = await dataSource.query(
      `INSERT INTO crypto_wallets (workspace_id, address) VALUES ($1, '0xdef') RETURNING id`,
      [workspaceId],
    );
    const [line] = await dataSource.query(
      `INSERT INTO balance_accounts (workspace_id, parent_id, code, name, account_type, sub_type, account_kind)
       SELECT workspace_id, id, 'CUSTOM_CRYPTO', 'Crypto', account_type, sub_type, 'crypto'
         FROM balance_accounts WHERE workspace_id = $1 AND code = 'ASSET_INVESTMENTS' RETURNING id`,
      [workspaceId],
    );
    const worth = (amount: number, day: string) =>
      dataSource.query(
        `INSERT INTO balance_snapshots (workspace_id, account_id, snapshot_date, amount, currency)
         VALUES ($1, $2, $3, $4, $5)`,
        [workspaceId, line.id, day, amount, BASE],
      );
    // 1000 of coins held since before the window opens.
    await worth(1000, '2020-01-01');
    const before = await read();

    const pair = async (bank: 'income' | 'expense', amount: number, bankWallet: string | null) => {
      const legs = [
        await insert(bank, amount, bankWallet),
        await insert(bank === 'expense' ? 'income' : 'expense', amount, null),
      ];
      await dataSource.query(
        'UPDATE transactions SET transfer_pair_id = $1, crypto_wallet_id = CASE WHEN id = $2 THEN $3::uuid END WHERE id IN ($1, $2)',
        [legs[0], legs[1], wallet.id],
      );
      return legs;
    };
    const bought = await pair('expense', 400, fixture.wallets.euro);
    await worth(1400, DAY_A);
    expect(await read()).toEqual(before);

    const sold = await pair('income', 600, null);
    await worth(800, DAY_B);
    expect(await read()).toEqual(before);

    // Between two crypto wallets, less a fee: no money came in or went out.
    const moved = await pair('expense', 50, null);
    await dataSource.query('UPDATE transactions SET crypto_wallet_id = $2, debit = 60, amount = 60 WHERE id = $1', [
      moved[0],
      wallet.id,
    ]);
    expect(await read()).toEqual(before);

    // The bank side still waits in Review: nothing has left the bank yet.
    const waiting = await pair('expense', 70, fixture.wallets.euro);
    await dataSource.query('UPDATE transactions SET is_verified = false WHERE id = $1', [waiting[0]]);
    expect(await read()).toEqual(before);

    // Coins moved into a brokerage account, linked as a contribution: out of one line, into another.
    const [brokerage] = await dataSource.query(
      `INSERT INTO balance_accounts (workspace_id, parent_id, code, name, account_type, sub_type, account_kind)
       SELECT workspace_id, parent_id, 'CUSTOM_BROKERAGE', 'Brokerage', account_type, sub_type, 'investment'
         FROM balance_accounts WHERE id = $1 RETURNING id`,
      [line.id],
    );
    const contributed = await insert('expense', 90, null);
    await dataSource.query(
      `UPDATE transactions SET crypto_wallet_id = $2, investment_account_id = $3,
         transfer_pair_id = id, transfer_pair_kind = 'investment' WHERE id = $1`,
      [contributed, wallet.id, brokerage.id],
    );
    expect(await read()).toEqual(before);

    await dataSource.query('DELETE FROM transactions WHERE id = ANY($1)', [
      [...bought, ...sold, ...moved, ...waiting, contributed],
    ]);
    await dataSource.query('DELETE FROM balance_accounts WHERE id = ANY($1)', [[line.id, brokerage.id]]);
  });

  it('a crypto row in a currency without a rate does not blank the pay-day plan', async () => {
    const before = await fixture.get('/forecast/paychecks');
    const id = await insert('income', 5, null);
    await dataSource.query(
      `UPDATE transactions SET currency = 'ZZN', crypto_wallet_id =
         (SELECT id FROM crypto_wallets WHERE workspace_id = $2 LIMIT 1) WHERE id = $1`,
      [id, fixture.owner.workspaceId],
    );

    expect(before.periods.length).toBeGreaterThan(0);
    expect((await fixture.get('/forecast/paychecks')).periods).toEqual(before.periods);
    await dataSource.query('DELETE FROM transactions WHERE id = $1', [id]);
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

  it('a card paid past zero is money held everywhere, never a smaller debt (#1984)', async () => {
    const before = await fixture.get('/wallets/summary');
    const netBefore = await fixture.get('/reports/net-worth?range=90d');
    await fixture
      .as(request(app.getHttpServer()).post('/wallets'))
      .send({ name: 'Example Overpaid Card', currency: BASE, initialBalance: 50, type: 'credit_card' })
      .expect(201);

    const summary = await fixture.get('/wallets/summary');
    expect(summary.debts).toBeCloseTo(before.debts, 2);
    expect(summary.assets).toBeCloseTo(before.assets + 50, 2);
    expect(summary.overpaidDebts).toBeCloseTo(50, 2);

    const netWorth = await fixture.get('/reports/net-worth?range=90d');
    expect(netWorth.liabilitiesTotal).toBeCloseTo(netBefore.liabilitiesTotal, 2);
    expect(netWorth.assetsTotal).toBeCloseTo(netBefore.assetsTotal + 50, 2);
    expect(netWorth.current).toBeCloseTo(summary.assets - summary.debts, 2);
    expect(await total()).toBeCloseTo(summary.assets - summary.debts, 2);

    const sheet = await fixture.get('/reports/balance/sheet');
    expect(sheet.isBalanced).toBe(true);
  });

  it('leaves cash unknown while a card whose balance has no rate may be paid past zero (#1984)', async () => {
    const card = await fixture
      .as(request(app.getHttpServer()).post('/wallets'))
      .send({ name: 'Example Unrated Card', currency: BASE, initialBalance: 50, type: 'credit_card' })
      .expect(201);
    const [row] = await dataSource.query(
      `INSERT INTO transactions
         (transaction_date, counterparty_name, payment_purpose, transaction_type, workspace_id,
          amount, debit, currency, wallet_id, is_verified)
       VALUES ($1, 'Example Payee', 'Invariant', 'expense', $2, 80, 80, 'ZZY', $3, true) RETURNING id`,
      [DAY_A, fixture.owner.workspaceId, card.body.id],
    );

    const netWorth = await fixture.get('/reports/net-worth?range=90d');
    const sheet = await fixture.get('/reports/balance/sheet');
    const cash = sheet.assets.sections.find((section: { code: string }) => section.code === 'ASSET_CASH');
    await dataSource.query('DELETE FROM transactions WHERE id = $1', [row.id]);

    expect(netWorth.groups.find((group: { key: string }) => group.key === 'cash')?.amount).toBeNull();
    expect(netWorth.assetsTotal).toBeNull();
    expect(cash.amount).toBeNull();
  });
});
