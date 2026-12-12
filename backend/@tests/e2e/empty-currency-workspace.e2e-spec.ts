vi.mock('franc', () => ({
  franc: () => 'und',
}));

import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { deleteUserByEmail, e2eTestingModule } from './helpers/e2e-app';
import {
  BASE,
  DAY_A,
  LAST_MONTH,
  LAST_MONTH_END,
  type MoneyFixture,
  seedMoneyFixture,
  stubRateProviders,
} from './helpers/money-fixture';

/**
 * A row with no currency is in the workspace's currency (EUR here, the installation default is
 * USD): counted as it is, not read as USD, which has no rate. A code that is not a currency stays
 * itself: it has no rate, so it is named and left out, never counted as the workspace currency.
 */
describe('A row with no currency (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let fixture: MoneyFixture;
  const email = `empty-currency-${Date.now()}@example.com`;
  const emptyShop = 'Example Empty Shop';
  const oddShop = 'Example Odd Code Shop';

  beforeAll(async () => {
    stubRateProviders();
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    fixture = await seedMoneyFixture(app, dataSource, email);
    // The tests show the books in dinars, and the fixture's yen have no route to them but this one.
    await fixture
      .as(request(app.getHttpServer()).post('/exchange-rates/manual'))
      .send({ from: 'JPY', to: 'KWD', rate: 0.002, date: DAY_A })
      .expect(201);
    for (const [shop, amount, currency] of [
      [emptyShop, 40, ''],
      [oddShop, 7, 'USDT'],
    ] as const) {
      await dataSource.query(
        `INSERT INTO transactions
           (transaction_date, counterparty_name, payment_purpose, transaction_type, workspace_id,
            amount, debit, currency, category_id, is_verified)
         VALUES ($1, $2, 'Purchase', 'expense', $3, $4, $4, $5, $6, true)`,
        [`${LAST_MONTH}-20`, shop, fixture.owner.workspaceId, amount, currency, fixture.categories.food],
      );
    }
  });

  afterAll(async () => {
    if (dataSource) await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  /** The overview draws nothing while a row has no rate, so conversion is checked without it. */
  const setOddCurrency = (currency: string) =>
    dataSource.query(
      'UPDATE transactions SET currency = $1 WHERE workspace_id = $2 AND counterparty_name = $3',
      [currency, fixture.owner.workspaceId, oddShop],
    );

  it('is counted in the workspace currency by the overview; a malformed code is named, not counted', async () => {
    expect(process.env.DEFAULT_CURRENCY ?? 'USD').not.toBe(BASE);
    const url = `/transactions/overview?dateFrom=${LAST_MONTH}-01&dateTo=${LAST_MONTH_END}&convertTo=${BASE}`;
    const withOddRow = await fixture.get(url);
    // No rate, no slices: the rows that convert would read as the whole month.
    expect(withOddRow.destinations).toEqual([]);
    expect(withOddRow.missing.map((gap: { currency: string }) => gap.currency)).toContain('USDT');

    await setOddCurrency(BASE);
    const overview = await fixture.get(url);
    await setOddCurrency('USDT');
    const destinations = Object.fromEntries(
      overview.destinations.map((slice: { name: string; value: number }) => [slice.name, slice.value]),
    );
    const missing = overview.missing.map((gap: { currency: string }) => gap.currency);

    expect(destinations[emptyShop]).toBe(40);
    expect(destinations[oddShop]).toBe(7);
    expect(missing).not.toContain('USD');
  });

  it('finds the workspace currency itself when no currency is asked for, and does not read an empty row as the display currency', async () => {
    const period = `dateFrom=${LAST_MONTH}-01&dateTo=${LAST_MONTH_END}`;
    await setOddCurrency(BASE);
    const named = await fixture.get(`/transactions/overview?${period}&convertTo=${BASE}`);
    const unasked = await fixture.get(`/transactions/overview?${period}`);
    const inDinar = await fixture.get(`/transactions/overview?${period}&convertTo=KWD`);
    const valueOf = (overview: { destinations: Array<{ name: string; value: number }> }) =>
      overview.destinations.find(slice => slice.name === emptyShop)?.value;

    // A lookup that returned nothing would make the unasked currency USD: every row missing.
    expect(valueOf(unasked)).toBe(valueOf(named));
    expect(unasked.missing.map((gap: { currency: string }) => gap.currency)).not.toContain('USD');
    // Shown in dinars, the empty row is still euros converted: read as dinars it would stay 40.
    expect(valueOf(inDinar)).toBeGreaterThan(0);
    expect(valueOf(inDinar)).not.toBe(40);
    await setOddCurrency('USDT');
  });

  it('follows a change of the workspace currency at once, for reads and for a new subscription', async () => {
    const setCurrency = (currency: string) =>
      fixture
        .as(request(app.getHttpServer()).patch(`/workspaces/${fixture.owner.workspaceId}`))
        .send({ currency })
        .expect(200);
    const period = `dateFrom=${LAST_MONTH}-01&dateTo=${LAST_MONTH_END}`;
    const valueOf = (overview: { destinations: Array<{ name: string; value: number }> }) =>
      overview.destinations.find(slice => slice.name === emptyShop)?.value;

    await setOddCurrency(BASE);
    await fixture.get(`/transactions/overview?${period}`);
    await setCurrency('KWD');
    try {
      // The empty row is now dinars: shown in dinars it is its own 40, not euros converted.
      expect(valueOf(await fixture.get(`/transactions/overview?${period}`))).toBe(40);
      // Asked in euros, the same row is dinars converted: positive, and not its own 40.
      const inEuros = valueOf(await fixture.get(`/transactions/overview?${period}&convertTo=${BASE}`));
      expect(inEuros).toBeGreaterThan(0);
      expect(inEuros).not.toBe(40);
      const created = await fixture
        .as(request(app.getHttpServer()).post('/subscriptions'))
        .send({ vendorName: 'Example Plan', amount: 3, frequency: 'monthly', nextChargeDate: `${LAST_MONTH_END}` })
        .expect(201);
      expect(created.body.currency).toBe('KWD');
    } finally {
      await setCurrency(BASE);
      await setOddCurrency('USDT');
    }
  });

  it('answers a row with no currency in the workspace currency, in the list and as one row', async () => {
    const list = await fixture.get(`/transactions?limit=100&date_from=${LAST_MONTH}-01&date_to=${LAST_MONTH_END}`);
    const rows: Array<{ id: string; counterpartyName: string; currency: string }> = list.data;
    const empty = rows.find(candidate => candidate.counterpartyName === emptyShop);
    const odd = rows.find(candidate => candidate.counterpartyName === oddShop);

    expect(empty?.currency).toBe(BASE);
    expect(odd?.currency).toBe('USDT');
    expect((await fixture.get(`/transactions/${empty?.id}`)).currency).toBe(BASE);
  });

  it('answers the statement page with the workspace currency for a row of it that has none', async () => {
    const list = await fixture.get(`/transactions?limit=100&date_from=${LAST_MONTH}-01&date_to=${LAST_MONTH_END}`);
    const booked = list.data.find((row: { statementId: string | null }) => row.statementId);
    await dataSource.query(`UPDATE transactions SET currency = '' WHERE id = $1`, [booked.id]);

    const statement = await fixture.get(`/statements/${booked.statementId}`);
    const row = statement.transactions.find((candidate: { id: string }) => candidate.id === booked.id);

    expect(row.currency).toBe(BASE);
  });

  it('keeps the currency empty in the books, and unchanged in the audit entry, when an unrelated field is edited', async () => {
    const list = await fixture.get(`/transactions?limit=100&date_from=${LAST_MONTH}-01&date_to=${LAST_MONTH_END}`);
    const empty = list.data.find((row: { counterpartyName: string }) => row.counterpartyName === emptyShop);

    // Only the field that changed travels, as the app sends it: the answered currency is not written back.
    await fixture
      .as(request(app.getHttpServer()).put(`/transactions/${empty.id}`))
      .send({ comments: 'Checked by hand' })
      .expect(200);

    const [stored] = await dataSource.query('SELECT currency FROM transactions WHERE id = $1', [empty.id]);
    expect(stored.currency).toBe('');
    const audits = await dataSource.query('SELECT diff FROM audit_events WHERE entity_id = $1', [empty.id]);
    expect(audits.length).toBeGreaterThan(0);
    for (const { diff } of audits as Array<{ diff: { before?: { currency?: string }; after?: { currency?: string } } }>) {
      expect(diff.after?.currency).toBe(diff.before?.currency);
    }
  });
});
