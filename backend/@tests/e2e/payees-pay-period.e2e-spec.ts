import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { type PayPeriodContext, periodBounds, periodOf } from '../../src/contracts';
import { Transaction, TransactionType } from '../../src/entities';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * The Payees page's month is the workspace's pay period, as on Reports and
 * All transactions: a month starting on the 25th runs to the 24th of the next.
 */
describe('Payees page: the month follows the pay period (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `payees-period-${Date.now()}@example.com`;
  let owner: E2eAccount;

  const store = 'ACME Store';
  const nameless = 'Invoice number 12345';
  const rows: Array<[day: string, name: string, amount: number]> = [
    ['2026-05-24', store, 11],
    ['2026-05-25', store, 13],
    ['2026-06-10', nameless, 17],
    ['2026-06-24', nameless, 23],
    ['2026-06-26', store, 19],
    ['2026-03-10', store, 29],
  ];

  const server = () => app.getHttpServer();
  const read = async (path: string) =>
    (
      await request(server())
        .get(path)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId)
        .expect(200)
    ).body;
  const startOn = (day: number) =>
    request(server())
      .patch(`/workspaces/${owner.workspaceId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ monthStart: { kind: 'day', day } })
      .expect(200);
  const reported = async (context: PayPeriodContext, month: string) => {
    const { from, to } = periodBounds(context, month);
    return (await read(`/reports/cash-flow-map?dateFrom=${from}&dateTo=${to}`)).expense.total;
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, email, 'Member One');
    await dataSource.query("UPDATE workspaces SET currency = 'EUR' WHERE id = $1", [
      owner.workspaceId,
    ]);
    const repo = dataSource.getRepository(Transaction);
    for (const [day, name, amount] of rows) {
      await repo.save(
        repo.create({
          workspaceId: owner.workspaceId,
          transactionDate: new Date(day),
          counterpartyName: name,
          paymentPurpose: name,
          debit: amount,
          credit: null,
          amount,
          currency: 'EUR',
          transactionType: TransactionType.EXPENSE,
          isVerified: true,
        }),
      );
    }
  });

  afterAll(async () => {
    if (dataSource) await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  it('counts from the 25th to the 24th, the named payees and the line alike', async () => {
    await startOn(25);
    const context: PayPeriodContext = { monthStart: { kind: 'day', day: 25 } };
    const june = await read('/payees/overview?month=2026-06');

    // 2026-05-25 to 2026-06-24: 13 at the store, 17 and 23 without a payee.
    expect(june).toMatchObject({
      totalAmount: 13 + 17 + 23,
      rows: [expect.objectContaining({ name: store, count: 1, amount: 13 })],
      withoutPayee: { count: 2, amount: 17 + 23, lastSeen: '2026-06-24' },
    });
    expect(await reported(context, '2026-06')).toBe(june.totalAmount);
    expect(june.months.slice(0, 3)).toEqual([
      { month: '2026-06', count: 3 },
      { month: '2026-05', count: 1 },
      { month: '2026-04', count: 0 },
    ]);
  });

  it('names a period after the month it starts in when it starts mid-month', async () => {
    await startOn(15);
    const context: PayPeriodContext = { monthStart: { kind: 'day', day: 15 } };
    // 2026-02-15 to 2026-03-14 holds the payment of 2026-03-10.
    expect(periodOf(context, '2026-03-10')).toBe('2026-02');
    const february = await read('/payees/overview?month=2026-02');
    const march = await read('/payees/overview?month=2026-03');

    expect(february.totalAmount).toBe(29);
    expect(march.totalAmount).toBe(0);
    expect(await reported(context, '2026-02')).toBe(29);
    expect(february.months[0]).toEqual({ month: '2026-02', count: 1 });
    for (const month of ['2026-05', '2026-06']) {
      const result = await read(`/payees/overview?month=${month}`);
      const counted = rows.filter(([day]) => periodOf(context, day) === month).length;
      expect([result.totalAmount, result.months[0]]).toEqual([
        await reported(context, month),
        { month, count: counted },
      ]);
    }
    // All time counts its months from its own rows; a search counts them in a query of their
    // own (the rows are only the payees found), and the two agree.
    const allTime = await read('/payees/overview');
    const searched = await read(`/payees/overview?search=${encodeURIComponent(store)}`);
    expect(allTime.months).toEqual(searched.months);
  });

  it('turns down a month that is not one of the twelve', async () => {
    for (const month of ['2026-13', '2026-00']) {
      await request(server())
        .get(`/payees/overview?month=${month}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId)
        .expect(400);
    }
  });
});
