import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { maxAmountFor } from '../../src/contracts/money/minor';
import { WorkspaceCurrencyService } from '../../src/modules/workspaces/workspace-currency.service';
import { accessTokenOf, deleteUserByEmail, e2eTestingModule } from './helpers/e2e-app';

/**
 * An amount past what the money code counts exactly in its currency is a 400 naming the field and
 * the limit (#1725), never the 500 `toMinor` throws once it is too large. Each currency has its own
 * limit: 9 trillion in hundredths (EUR, IRR), 999,999,999,999.999 KWD, 99,999,999,999.9999 CLF.
 */
describe('A too-large amount (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let accessToken: string;
  let workspaceId: string;
  let categoryId: string;

  const testUser = {
    email: `huge-amount-e2e-${Date.now()}@example.com`,
    password: 'Test123!@#',
    name: 'Member One',
  };
  const TOO_LARGE_ISSUE = 'amount: The amount is too large';

  const manualExpense = (amount: string, currency = 'EUR') =>
    request(app.getHttpServer())
      .post('/statements/manual-expense')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('x-workspace-id', workspaceId)
      .field('amount', amount)
      .field('currency', currency)
      .field('merchant', 'Huge Example Shop')
      .field('date', '2026-02-20')
      .field('categoryId', categoryId);

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);

    await request(app.getHttpServer()).post('/auth/register').send(testUser);
    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: testUser.email, password: testUser.password });
    accessToken = accessTokenOf(login);
    workspaceId = login.body.user.workspaceId;

    const categories = await request(app.getHttpServer())
      .get('/categories?type=expense')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('x-workspace-id', workspaceId)
      .expect(200);
    categoryId = categories.body[0].id;
  });

  afterAll(async () => {
    if (dataSource && workspaceId) {
      await dataSource.query('DELETE FROM receipts WHERE workspace_id = $1', [workspaceId]);
      await dataSource.query('DELETE FROM payables WHERE workspace_id = $1', [workspaceId]);
      await dataSource.query('DELETE FROM transactions WHERE workspace_id = $1', [workspaceId]);
      await dataSource.query('DELETE FROM statements WHERE workspace_id = $1', [workspaceId]);
      await deleteUserByEmail(dataSource, testUser.email);
    }
    await app.close();
  });

  const send = (method: 'post' | 'put' | 'patch', path: string, body: object) =>
    request(app.getHttpServer())
      [method](path)
      .set('Authorization', `Bearer ${accessToken}`)
      .set('x-workspace-id', workspaceId)
      .send(body);
  const post = (path: string, body: object) => send('post', path, body);
  const rowOf = async (statementId: string) => {
    const [row] = await dataSource.query('SELECT id FROM transactions WHERE statement_id = $1', [
      statementId,
    ]);
    return row.id as string;
  };
  const storedAmount = async (id: string) => {
    const [row] = await dataSource.query(
      'SELECT amount::text AS amount FROM transactions WHERE id = $1',
      [id],
    );
    return row.amount as string;
  };
  /** The refusal a service gives: its own code, naming the field, the currency and the limit. */
  const expectTooLarge = (
    response: request.Response,
    field: string,
    currency: string,
    max: string,
  ) => {
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('AMOUNT_TOO_LARGE');
    expect(response.body.error.params).toEqual({ field, currency, max });
    expect(response.body.error.details.issues).toContain(`${field}: The amount is too large`);
  };
  const CLF_MAX = '99999999999.9999';
  const KWD_MAX = '999999999999.999';

  it('refuses an absurd manual expense in the schema, with a field error', async () => {
    const response = await manualExpense('99999999999999999').expect(400);

    expect(response.body.error.code).toBe('REQUEST_INVALID');
    expect(response.body.error.details.issues).toContain(TOO_LARGE_ISSUE);
  });

  it('refuses a EUR amount over the EUR limit, naming the limit', async () => {
    expectTooLarge(await manualExpense('9000000000001'), 'amount', 'EUR', '9000000000000');
  });

  it('creates an IRR amount past 250 billion, which IRR counts exactly', async () => {
    const response = await manualExpense('500000000000.50', 'IRR').expect(201);

    expect(Number(response.body.totalDebit)).toBe(500_000_000_000.5);
  });

  it('creates a CLF amount at the CLF limit and refuses one over it', async () => {
    const created = await manualExpense(CLF_MAX, 'CLF').expect(201);
    expect(await storedAmount(await rowOf(created.body.id))).toBe(CLF_MAX);

    expectTooLarge(await manualExpense('100000000000', 'CLF'), 'amount', 'CLF', CLF_MAX);
  });

  it('stores an edit at the KWD and CLF limits exactly as typed', async () => {
    const kwd = await rowOf((await manualExpense('11.5', 'KWD').expect(201)).body.id);
    await send('put', `/transactions/${kwd}`, { amount: Number(KWD_MAX) }).expect(200);
    expect(await storedAmount(kwd)).toBe(`${KWD_MAX}0`);

    const clf = await rowOf((await manualExpense('12.25', 'CLF').expect(201)).body.id);
    await send('put', `/transactions/${clf}`, { amount: Number(CLF_MAX) }).expect(200);
    expect(await storedAmount(clf)).toBe(CLF_MAX);
  });

  it('splits a KWD row at the limit into parts stored exactly', async () => {
    const row = await rowOf((await manualExpense(KWD_MAX, 'KWD').expect(201)).body.id);

    const split = await post(`/transactions/${row}/split`, {
      parts: [{ amount: 999_999_999_998.999 }, { amount: 1 }],
    }).expect(200);

    const parts = (split.body as Array<{ id: string }>).map(part => part.id);
    const stored = await Promise.all(parts.map(storedAmount));
    expect(stored.sort()).toEqual(['1.0000', '999999999998.9990']);
  });

  it('refuses a split part, a statement row and a bill past the CLF limit', async () => {
    const over = 100_000_000_001;
    const created = await manualExpense('12.5', 'CLF').expect(201);
    const rowId = await rowOf(created.body.id);

    expectTooLarge(
      await post(`/transactions/${rowId}/split`, { parts: [{ amount: over }, { amount: 1 }] }),
      'parts.amount',
      'CLF',
      CLF_MAX,
    );
    expectTooLarge(
      await post(`/statements/${created.body.id}/rows`, {
        transactionDate: '2026-02-21',
        counterpartyName: 'Huge Example Shop',
        amount: -over,
      }),
      'amount',
      'CLF',
      CLF_MAX,
    );
    expectTooLarge(
      await post('/payables', { vendor: 'Huge Example Supplier', amount: over, currency: 'CLF' }),
      'amount',
      'CLF',
      CLF_MAX,
    );
    await post('/payables', {
      vendor: 'Huge Example Supplier',
      amount: Number(CLF_MAX),
      currency: 'CLF',
    }).expect(201);
  });

  it('refuses an edit of a CLF row past the CLF limit and keeps the row', async () => {
    const row = await rowOf((await manualExpense('13.5', 'CLF').expect(201)).body.id);

    expectTooLarge(
      await send('put', `/transactions/${row}`, { amount: 100_000_000_001 }),
      'amount',
      'CLF',
      CLF_MAX,
    );
    expect(await storedAmount(row)).toBe('13.5000');
  });

  it('lets a row stored past the limit be edited while its figures stay, as the editor sends them', async () => {
    const row = await rowOf((await manualExpense('14.5', 'KWD').expect(201)).body.id);
    // Stored before the limit existed, with more fils than an edit keeps.
    const old = '4200000000000.123';
    await dataSource.query('UPDATE transactions SET amount = $1, debit = $1 WHERE id = $2', [
      old,
      row,
    ]);

    await send('put', `/transactions/${row}`, {
      amount: Number(old),
      debit: Number(old),
      credit: null,
      counterpartyName: 'ACME Store',
    }).expect(200);
    expect(await storedAmount(row)).toBe(`${old}0`);

    expectTooLarge(
      await send('put', `/transactions/${row}`, { amount: 4_200_000_000_001 }),
      'amount',
      'KWD',
      KWD_MAX,
    );
  });

  it('refuses a transaction edit past the limit with a field error', async () => {
    const row = await rowOf((await manualExpense('12.50').expect(201)).body.id);

    expectTooLarge(
      await send('put', `/transactions/${row}`, { amount: 9_500_000_000_000 }),
      'amount',
      'EUR',
      '9000000000000',
    );
    // Past anything a column holds: the schema refuses it, naming the field.
    const absurd = await send('put', `/transactions/${row}`, { amount: 1e15 }).expect(400);
    expect(absurd.body.error.details.issues).toContain(TOO_LARGE_ISSUE);
    expect(await storedAmount(row)).toBe('12.5000');
  });

  it('refuses a bill edit past the limit, and lets an old bill keep its amount', async () => {
    const bill = await post('/payables', {
      vendor: 'Example Supplier',
      amount: 100,
      currency: 'EUR',
    }).expect(201);
    expectTooLarge(
      await send('put', `/payables/${bill.body.id}`, { amount: 9_500_000_000_000 }),
      'amount',
      'EUR',
      '9000000000000',
    );
    const absurd = await send('put', `/payables/${bill.body.id}`, { amount: 1e15 }).expect(400);
    expect(absurd.body.error.details.issues).toContain(TOO_LARGE_ISSUE);

    await dataSource.query('UPDATE payables SET amount = $1 WHERE id = $2', [
      '9500000000000',
      bill.body.id,
    ]);
    await send('put', `/payables/${bill.body.id}`, {
      vendor: 'Example Supplier Ltd',
      amount: 9_500_000_000_000,
    }).expect(200);
  });

  it('refuses a journal line past its currency limit instead of failing', async () => {
    await dataSource.query('UPDATE workspaces SET ledger_base_currency = $1 WHERE id = $2', [
      'EUR',
      workspaceId,
    ]);
    const chart = await request(app.getHttpServer())
      .get('/ledger/accounts')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('x-workspace-id', workspaceId)
      .expect(200);
    const account = Object.fromEntries(
      (chart.body as Array<{ code: string; id: string }>).map(item => [item.code, item.id]),
    );
    const line = (accountId: string, side: string) => ({
      accountId,
      side,
      amount: '9999999999999',
      currency: 'KWD',
    });

    expectTooLarge(
      await post('/ledger/entries', {
        entryDate: '2026-09-10',
        lines: [
          line(account.ASSET_SUSPENSE, 'debit'),
          line(account.EQUITY_OPENING_BALANCE, 'credit'),
        ],
      }),
      'lines.amount',
      'KWD',
      KWD_MAX,
    );
  });

  const loanOf = async (currency: string, initialBalance: number) =>
    (
      await post('/wallets', {
        name: `ACME Bank - ${currency} loan`,
        type: 'loan',
        currency,
        initialBalance,
      }).expect(201)
    ).body.id as string;
  const loanTerms = (loan: string, principal: number, annualRate: number, termMonths: number) =>
    send('put', `/wallets/${loan}/loan-terms`, {
      principal,
      startDate: '2026-01-10',
      termMonths,
      paymentDay: 10,
      method: 'annuity',
      dayCount: '30/360',
      annualRate,
      rateChanges: [],
      extraPayments: [],
      recurringExtra: null,
      extraMode: 'reduce_term',
    });
  const schedule = (loan: string) =>
    request(app.getHttpServer())
      .get(`/wallets/${loan}/loan-schedule`)
      .set('Authorization', `Bearer ${accessToken}`)
      .set('x-workspace-id', workspaceId);
  const tryExtra = (loan: string, amount: number) =>
    post(`/wallets/${loan}/loan-schedule/what-if`, {
      extraPayments: [{ date: '2026-06-10', amount }],
      mode: 'reduce_term',
    });

  it('refuses CLF loan terms past the CLF limit instead of failing', async () => {
    const loan = await loanOf('CLF', -1000);

    expectTooLarge(await loanTerms(loan, 999_999_999_999, 6, 360), 'amount', 'CLF', CLF_MAX);
  });

  it('refuses a what-if extra payment past the limit', async () => {
    const loan = await loanOf('CLF', -1000);
    await loanTerms(loan, 1000, 6, 12).expect(200);

    expectTooLarge(await tryExtra(loan, 100_000_000_000), 'amount', 'CLF', CLF_MAX);
    await tryExtra(loan, 100).expect(200);
  });

  // 100% a year over 600 months: the interest adds up past what the money code counts exactly.
  it.each([
    ['CLF', 99_999_999_999],
    ['KWD', 999_999_999_999.999],
  ])('plans %s terms whose interest is too large to count, and says the saving cannot be shown', async (
    currency,
    principal,
  ) => {
    const loan = await loanOf(currency, -1000);
    await loanTerms(loan, principal, 100, 600).expect(200);
    const planned = await schedule(loan).expect(200);
    expect(planned.body.plan.totalInterest).toBeGreaterThan(maxAmountFor(currency));

    const tried = await tryExtra(loan, 100).expect(200);
    // No figure rather than one that is nearly right; the rest of the what-if stands.
    expect(tried.body.interestSaved).toBeNull();
    expect(typeof tried.body.monthsSaved).toBe('number');
    expect(tried.body.scenario.periods).toBeGreaterThan(0);
  });

  it("projects no plan from a real balance past the currency's limit, instead of failing", async () => {
    // Owed 950 billion CLF: under the loan ceiling of a trillion, past the CLF limit.
    const loan = await loanOf('CLF', -950_000_000_000);
    await loanTerms(loan, 1000, 6, 12).expect(200);

    const response = await schedule(loan).expect(200);
    expect(response.body.projection).toBeNull();
  });

  it('lets a receipt with no currency keep a barcode line read as an amount on a vendor edit', async () => {
    const [user] = await dataSource.query('SELECT id FROM users WHERE email = $1', [
      testUser.email,
    ]);
    const lines = [
      { description: 'Widget', amount: 12.5 },
      { description: 'Code 9780000000000', amount: 9_780_000_000_000 },
    ];
    const [receipt] = await dataSource.query(
      `INSERT INTO receipts (user_id, workspace_id, subject, sender, received_at, parsed_data)
       VALUES ($1, $2, 'Example Shop receipt', 'shop@example.com', now(), $3) RETURNING id`,
      [user.id, workspaceId, JSON.stringify({ vendor: 'Example Shop', amount: 12.5, lineItems: lines })],
    );
    const own = await app.get(WorkspaceCurrencyService).resolve(workspaceId);
    const edit = (vendor: string, currency: string) =>
      send('patch', `/receipts/${receipt.id}`, {
        parsedData: { vendor, amount: 12.5, currency, date: '2026-02-20', lineItems: lines },
      });

    // The form sends the workspace currency for a receipt with none of its own.
    await edit('Example Shop Renamed', own).expect(200);
    // Another currency re-checks every figure: the barcode line is past the KWD limit.
    expectTooLarge(await edit('Example Shop', 'KWD'), 'parsedData.lineItems.amount', 'KWD', KWD_MAX);
  });

  it('skips an SMS past the limit as too large and books nothing from it', async () => {
    const response = await post('/statements/sms', {
      text: 'USD 9500000000000.00 debited from A/c XX0011 at Example Kiosk',
    }).expect(201);

    expect(response.body.created).toEqual([]);
    expect(response.body.skipped).toEqual([{ index: 0, reason: 'too_large' }]);
  });

  it.each([
    {
      target: 'payables',
      mapping: { vendor: 0, amount: 1, currency: 2 },
      rows: [
        ['Huge Example Supplier', '100000000001', 'CLF'],
        ['Small Example Supplier', '12.5', 'CLF'],
      ],
    },
    {
      target: 'transactions',
      mapping: { date: 0, merchant: 1, amount: 2, currency: 3 },
      rows: [
        ['2026-03-02', 'Huge Example Shop', '-100000000001', 'CLF'],
        ['2026-03-03', 'Corner Cafe', '-4.50', 'CLF'],
      ],
    },
  ])('refuses the $target row past the limit by its row, the same in the dry run', async ({
    target,
    mapping,
    rows,
  }) => {
    const run = (dryRun: boolean) =>
      post('/entity-imports', {
        target,
        mapping,
        rows,
        fileName: 'export.csv',
        dryRun,
        options: { currency: 'EUR' },
      }).expect(201);
    const outcome = (body: { rows: Array<{ index: number; status: string; reason?: string }> }) =>
      body.rows.map(({ index, status, reason }) => ({ index, status, reason }));
    const expected = [
      { index: 0, status: 'error', reason: 'amount_too_large' },
      { index: 1, status: 'created', reason: undefined },
    ];

    expect(outcome((await run(true)).body)).toEqual(expected);
    expect(outcome((await run(false)).body)).toEqual(expected);
  });
});
