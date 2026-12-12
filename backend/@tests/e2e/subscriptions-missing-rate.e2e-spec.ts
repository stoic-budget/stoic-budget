vi.mock('franc', () => ({
  franc: () => 'und',
}));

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

/**
 * A subscription in a currency with no rate to the workspace's makes the summary's money
 * figures null (never a face-value sum) and the summary names the currency, so a rate can be
 * added; the charge calendar still names its currencies (#787).
 */
describe('Subscriptions summary with a missing rate (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `subs-missing-rate-${Date.now()}@example.com`;
  let owner: E2eAccount;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();
  const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  const subscribe = async (vendorName: string, currency: string) => {
    const created = await as(request(server()).post('/subscriptions'))
      .send({ vendorName, amount: 10, frequency: 'monthly', currency, nextChargeDate: inDays(5) })
      .expect(201);
    await as(request(server()).post(`/subscriptions/${created.body.id}/confirm`)).expect(201);
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    owner = await registerAccount(app, email, 'Member One');
    await as(request(server()).patch(`/workspaces/${owner.workspaceId}`))
      .send({ currency: 'EUR' })
      .expect(200);
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('names nothing while every subscription is in the workspace currency', async () => {
    await subscribe('ACME Music', 'EUR');

    const summary = await as(request(server()).get('/subscriptions/summary')).expect(200);

    expect(summary.body.missingRates).toBeUndefined();
    expect(summary.body.totalMonthlyCost).toBe(10);
  });

  it('names a currency with no rate, and shows no total', async () => {
    // XTS is the code ISO keeps for testing: no source has a rate for it.
    await subscribe('ACME Test Plan', 'XTS');

    const summary = await as(request(server()).get('/subscriptions/summary')).expect(200);

    expect(summary.body.missingRates).toEqual(['XTS']);
    expect(summary.body.totalMonthlyCost).toBeNull();
    expect(summary.body.upcoming30DaysAmount).toBeNull();
    // Counts stay counts.
    expect(summary.body.activeCount).toBe(2);
  });

  it('names a bill currency without a rate in the charge calendar (#787)', async () => {
    // XBB (a bond unit, no rate source), on no plan: only the bill can bring it in.
    await as(request(server()).post('/payables'))
      .send({ vendor: 'ACME Vault', amount: 25, currency: 'XBB', dueDate: inDays(5) })
      .expect(201);

    const calendar = await as(request(server()).get('/subscriptions/charge-calendar?months=2')).expect(200);

    expect(calendar.body.missingRates).toEqual(['XBB', 'XTS']);
    const bill = calendar.body.rows.find((row: { vendorName: string }) => row.vendorName === 'ACME Vault');
    // Due in five days: this month or the next. The cell is null, never 25 at face value.
    expect(bill.amounts.filter((amount: number | null) => amount === null)).toHaveLength(1);
    expect(bill.amounts.some((amount: number | null) => amount === 25)).toBe(false);
    // The month holding it has no total.
    expect(calendar.body.monthTotals).toContain(null);

    const status = await as(request(server()).get('/subscriptions/month-status')).expect(200);
    expect(status.body.missingRates).toContain('XTS');
    expect(status.body.paidAmount).toBeNull();
    expect(status.body.unpaidAmount).toBeNull();
    expect(
      status.body.items.find((item: { vendorName: string }) => item.vendorName === 'ACME Test Plan').amount,
    ).toBeNull();
  });

  it('shows the figures again once a manual rate starts on the day the answer names', async () => {
    const before = await as(request(server()).get('/subscriptions/charge-calendar?months=2')).expect(200);
    expect(before.body.missing.map((gap: { currency: string }) => gap.currency)).toEqual(['XBB', 'XTS']);

    for (const gap of before.body.missing as Array<{ currency: string; firstDay: string }>) {
      await as(request(server()).post('/exchange-rates/manual'))
        .send({ from: gap.currency, to: 'EUR', rate: 0.5, date: gap.firstDay })
        .expect(201);
    }

    const calendar = await as(request(server()).get('/subscriptions/charge-calendar?months=2')).expect(200);
    expect(calendar.body.missing).toBeUndefined();
    expect(calendar.body.monthTotals).not.toContain(null);
    const summary = await as(request(server()).get('/subscriptions/summary')).expect(200);
    // 10 EUR plus 10 XTS at 0.5.
    expect(summary.body.totalMonthlyCost).toBe(15);
    expect(summary.body.missingRates).toBeUndefined();
    const status = await as(request(server()).get('/subscriptions/month-status')).expect(200);
    expect(status.body.paidAmount).not.toBeNull();
    expect(status.body.unpaidAmount).not.toBeNull();
  });
});
