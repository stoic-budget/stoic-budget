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

const day = (date: Date) => date.toISOString().slice(0, 10);

interface Event {
  date: string;
  label: string;
  amount: number;
  kind: string;
}

/**
 * A loan's payments are owed whether or not its reminders are on (#1812):
 * with them the bill series carries the payments into the forecast, without
 * them the schedule does, and turning them on and off changes nothing there.
 */
describe('Loan payments in the forecast, reminders on or off (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `loan-forecast-${Date.now()}@example.com`;
  let owner: E2eAccount;
  let loanId: string;
  const loanName = 'ACME Bank - Car loan';

  const start = new Date();
  start.setUTCDate(1);
  start.setUTCMonth(start.getUTCMonth() - 2);
  const terms = {
    principal: 12_000,
    startDate: day(start),
    termMonths: 24,
    paymentDay: 5,
    method: 'annuity',
    dayCount: '30/360',
    annualRate: 6,
  };

  const call = (method: 'get' | 'post' | 'put', url: string, status: number, body?: object) => {
    const req = request(app.getHttpServer())
      [method](url)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('x-workspace-id', owner.workspaceId);
    return (body ? req.send(body) : req).expect(status);
  };
  /** The loan's payments in the 90-day forecast, as a person reads them. */
  const loanPayments = async () => {
    const events: Event[] = (await call('get', '/forecast?days=90', 200)).body.events;
    return events
      .filter(event => event.label === loanName)
      .map(({ date, label, amount, kind }) => ({ date, label, amount, kind }));
  };
  const saveTerms = (remindDaysBefore: number | null) =>
    call('put', `/wallets/${loanId}/loan-terms`, 200, { ...terms, remindDaysBefore });

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, email, 'Member One');
    const [{ currency }] = await dataSource.query('SELECT currency FROM workspaces WHERE id = $1', [
      owner.workspaceId,
    ]);
    loanId = (
      await call('post', '/wallets', 201, {
        name: loanName,
        type: 'loan',
        currency,
        initialBalance: -terms.principal,
      })
    ).body.id;
    await call('post', '/wallets', 201, {
      name: 'ACME Bank - Everyday',
      type: 'checking',
      currency,
      initialBalance: 5_000,
    });
  });

  afterAll(async () => {
    if (dataSource) await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  it('shows the scheduled payments with reminders off, on, and off again', async () => {
    await saveTerms(null);
    const plan = (await call('get', `/wallets/${loanId}/loan-schedule`, 200)).body.plan.rows as Array<{
      date: string;
      payment: number;
    }>;
    const today = day(new Date());
    const ahead = plan.filter(row => row.date >= today).slice(0, 2);

    const off = await loanPayments();
    // Three payment days fall in any 90 days; the first two are enough to pin them.
    expect(off.length).toBeGreaterThanOrEqual(2);
    expect(off.slice(0, 2)).toEqual(
      ahead.map(row => ({ date: row.date, label: loanName, amount: -row.payment, kind: 'payable' })),
    );

    await saveTerms(3);
    expect(await loanPayments()).toEqual(off);

    await saveTerms(null);
    expect(await loanPayments()).toEqual(off);
  });
});
