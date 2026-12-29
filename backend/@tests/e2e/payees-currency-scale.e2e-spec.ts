import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { Transaction, TransactionType } from '../../src/entities';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * The Payees page and a payee's own page answer a three-decimal currency to the
 * fils, as the rows hold it; a two- or zero-decimal one as before (#2153).
 */
describe('Payees: amounts to the currency’s own decimals (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `payees-scale-${Date.now()}@example.com`;
  let owner: E2eAccount;

  const store = 'ACME Store';
  // Last month, so the payee's own page (the last twelve months) always shows it.
  const now = new Date();
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1))
    .toISOString()
    .slice(0, 7);
  // Two payments of 1.005 and 2.671: 3.676 in all, 1.838 on average.
  const payments = [1.005, 2.671];

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const read = async (path: string) =>
    (await as(request(app.getHttpServer()).get(path)).expect(200)).body;

  const bookIn = async (currency: string, amounts: number[], received: number[] = []) => {
    await dataSource.query('DELETE FROM transactions WHERE workspace_id = $1', [owner.workspaceId]);
    await dataSource.query('UPDATE workspaces SET currency = $2 WHERE id = $1', [
      owner.workspaceId,
      currency,
    ]);
    const repo = dataSource.getRepository(Transaction);
    const rows = [
      ...amounts.map(amount => ({ amount, income: false })),
      ...received.map(amount => ({ amount, income: true })),
    ];
    for (const { amount, income } of rows) {
      await repo.save(
        repo.create({
          workspaceId: owner.workspaceId,
          transactionDate: new Date(`${month}-10`),
          counterpartyName: store,
          paymentPurpose: store,
          debit: income ? null : amount,
          credit: income ? amount : null,
          amount,
          currency,
          transactionType: income ? TransactionType.INCOME : TransactionType.EXPENSE,
          isVerified: true,
        }),
      );
    }
  };

  /** The store's figures on the Payees page and on its own page. */
  const figures = async () => {
    const overview = await read(`/payees/overview?month=${month}`);
    const row = overview.rows.find((item: { name: string }) => item.name === store);
    const summary = await read(`/payees/${row.id}/summary`);
    const peers = await read(`/payees/${row.id}/peers`);
    return {
      row: row.amount,
      total: overview.totalAmount,
      spent: summary.spentLastYear,
      average: summary.averageSpent,
      month: summary.months.find((item: { month: string }) => item.month === month)?.spent,
      received: summary.receivedLastYear,
      chart: peers.series[0].values[peers.months.indexOf(month)],
    };
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    owner = await registerAccount(app, email, 'Member One');
  });

  afterAll(async () => {
    if (dataSource) await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  it('keeps the fils of KWD payments', async () => {
    await bookIn('KWD', payments, [0.125, 0.006]);
    expect(await figures()).toEqual({
      row: 3.676,
      total: 3.676,
      spent: 3.676,
      average: 1.838,
      month: 3.676,
      chart: 3.676,
      received: 0.131,
    });
    await bookIn('KWD', [1.005]);
    expect(await figures()).toEqual({
      row: 1.005,
      total: 1.005,
      spent: 1.005,
      average: 1.005,
      month: 1.005,
      chart: 1.005,
      received: 0,
    });
  });

  it('answers EUR to the cent and JPY as before', async () => {
    await bookIn('EUR', [10.25, 2.5]);
    expect(await figures()).toEqual({
      row: 12.75,
      total: 12.75,
      spent: 12.75,
      average: 6.38,
      month: 12.75,
      chart: 12.75,
      received: 0,
    });
    await bookIn('JPY', [1250]);
    expect(await figures()).toEqual({
      row: 1250,
      total: 1250,
      spent: 1250,
      average: 1250,
      month: 1250,
      chart: 1250,
      received: 0,
    });
  });
});
