vi.mock('franc', () => ({
  franc: () => 'und',
}));

import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import * as Schema from 'effect/Schema';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import {
  BulkConversion,
  DashboardCommitmentsResponse,
  ExchangeRateQuote,
  ForecastResponse,
  PaycheckPlanResponse,
} from '../../src/contracts';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * A forecast is unknown whichever input lacks a rate: an account, a subscription, a row in the
 * history the averages are built from. Each case is its own workspace, so none hides another.
 * XTS is the ISO code kept for testing: no source has a rate for it.
 */
describe('Forecast with an input that has no rate (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const kinds = ['account', 'subscription', 'history', 'none'] as const;
  const accounts = new Map<(typeof kinds)[number], E2eAccount>();

  /** The contract the page reads, checked against the answer with its nulls in. */
  const matches = (schema: Schema.Top, body: unknown) =>
    Schema.decodeUnknownSync(schema as Schema.Codec<unknown, unknown>, {
      onExcessProperty: 'ignore',
    })(body);

  const as = (account: E2eAccount, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', account.workspaceId);
  const server = () => app.getHttpServer();
  const day = (offset: number) => {
    const date = new Date();
    date.setDate(date.getDate() + offset);
    return date.toISOString().slice(0, 10);
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);

    for (const kind of kinds) {
      const account = await registerAccount(app, `forecast-${kind}-${stamp}@example.com`, kind);
      await as(account, request(server()).patch(`/workspaces/${account.workspaceId}`))
        .send({ currency: 'USD' })
        .expect(200);
      accounts.set(kind, account);
    }
    const get = (kind: (typeof kinds)[number]) => accounts.get(kind) as E2eAccount;

    await as(get('account'), request(server()).post('/wallets'))
      .send({ name: 'Foreign cash', currency: 'XTS', initialBalance: 100 })
      .expect(201);

    const subscription = await as(get('subscription'), request(server()).post('/subscriptions'))
      .send({
        vendorName: 'Example Streaming',
        amount: 9.99,
        frequency: 'monthly',
        currency: 'XTS',
        nextChargeDate: day(6),
      })
      .expect(201);
    await as(get('subscription'), request(server()).put(`/subscriptions/${subscription.body.id}`))
      .send({ status: 'active' })
      .expect(200);

    for (const monthsBack of [1, 2, 3]) {
      const date = new Date();
      date.setMonth(date.getMonth() - monthsBack);
      await dataSource.query(
        `INSERT INTO transactions (workspace_id, transaction_date, counterparty_name, payment_purpose,
           amount, debit, currency, transaction_type, is_verified)
         VALUES ($1, $2, 'ACME Shop', 'Groceries', 40, 40, 'XTS', 'expense', true)`,
        [get('history').workspaceId, date.toISOString().slice(0, 10)],
      );
    }
  });

  afterAll(async () => {
    for (const kind of kinds) {
      await deleteUserByEmail(dataSource, `forecast-${kind}-${stamp}@example.com`);
    }
    await app.close();
  });

  it.each(['account', 'subscription', 'history'] as const)(
    'is unknown when only the %s lacks a rate',
    async kind => {
      const res = await as(
        accounts.get(kind) as E2eAccount,
        request(server()).get('/forecast?days=30'),
      ).expect(200);

      expect(res.body.missingRates).toEqual(['XTS']);
      expect(res.body.closingBalance).toBeNull();
      expect(res.body.safeToSpend.amount).toBeNull();
      expect(res.body.days).toEqual([]);
      matches(ForecastResponse, res.body);
    },
  );

  it('leaves a commitment in a currency with no rate out of the figures and names it', async () => {
    const res = await as(
      accounts.get('subscription') as E2eAccount,
      request(server()).get('/dashboard/commitments?days=30'),
    ).expect(200);

    expect(res.body.missingRates).toEqual(['XTS']);
    expect(res.body.totalCommitted).toBeNull();
    expect(res.body.lowestBalance).toBeNull();
    expect(res.body.items).toEqual([]);
    matches(DashboardCommitmentsResponse, res.body);
  });

  it('has no opening balance when an account is in a currency with no rate', async () => {
    const res = await as(
      accounts.get('account') as E2eAccount,
      request(server()).get('/dashboard/commitments?days=30'),
    ).expect(200);

    expect(res.body.openingBalance).toBeNull();
    expect(res.body.lowestBalance).toBeNull();
    expect(res.body.missingRates).toEqual(['XTS']);
    matches(DashboardCommitmentsResponse, res.body);
  });

  it('draws no paycheck periods when a commitment has no rate, and names the currency', async () => {
    const res = await as(
      accounts.get('subscription') as E2eAccount,
      request(server()).get('/forecast/paychecks'),
    ).expect(200);

    expect(res.body.periods).toEqual([]);
    expect(res.body.rates).toContainEqual({ currency: 'XTS', rate: null, rateDate: null });
    matches(PaycheckPlanResponse, res.body);
  });

  it('answers a null rate, in the shape of its contract, for a pair with none', async () => {
    const account = accounts.get('none') as E2eAccount;
    const quote = await as(account, request(server()).get('/exchange-rates?from=XTS&to=USD')).expect(200);
    const bulk = await as(account, request(server()).post('/exchange-rates/convert'))
      .send({ items: [{ amount: 5, currency: 'XTS' }], targetCurrency: 'USD' })
      .expect(201);

    expect(quote.body).toMatchObject({ rate: null, missing: true });
    expect(bulk.body.results[0]).toMatchObject({ converted: null, rate: null, missing: true });
    matches(ExchangeRateQuote, quote.body);
    matches(BulkConversion, bulk.body);
  });

  it('is a number when nothing lacks a rate', async () => {
    const res = await as(
      accounts.get('none') as E2eAccount,
      request(server()).get('/forecast?days=30'),
    ).expect(200);

    expect(res.body.missingRates).toBeUndefined();
    expect(typeof res.body.closingBalance).toBe('number');
  });
  it('answers numbers again once the rate is set for the day it names', async () => {
    const account = accounts.get('account') as E2eAccount;
    const before = await as(account, request(server()).get('/forecast?days=30')).expect(200);
    expect(before.body.missingRates).toEqual(['XTS']);

    await as(account, request(server()).post('/exchange-rates/manual'))
      .send({ from: 'XTS', to: 'USD', rate: 2, date: day(0) })
      .expect(201);

    const after = await as(account, request(server()).get('/forecast?days=30')).expect(200);
    const commitments = await as(
      account,
      request(server()).get('/dashboard/commitments?days=30'),
    ).expect(200);

    expect(after.body.missingRates).toBeUndefined();
    expect(typeof after.body.closingBalance).toBe('number');
    expect(commitments.body.openingBalance).toBe(200);
    matches(ForecastResponse, after.body);
  });

  // The forecast names no day with its missing rate, so its link opens the rates page on this one.
  it.each(['subscription', 'history'] as const)(
    'comes back from the day the rates page offers when the %s lacked the rate',
    async kind => {
      const account = accounts.get(kind) as E2eAccount;
      const coverage = await as(account, request(server()).get('/exchange-rates/coverage')).expect(200);
      const offered = coverage.body.currencies.find(
        (item: { currency: string }) => item.currency === 'XTS',
      ).firstMissingDay;

      await as(account, request(server()).post('/exchange-rates/manual'))
        .send({ from: 'XTS', to: 'USD', rate: 2, date: offered })
        .expect(201);

      const after = await as(account, request(server()).get('/forecast?days=30')).expect(200);
      expect(after.body.missingRates).toBeUndefined();
      expect(typeof after.body.safeToSpend.amount).toBe('number');
    },
  );
});
