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

interface Slice {
  key: string;
  name: string;
  value: number;
}

/**
 * The All transactions page's pies and income answer a three-decimal currency
 * to the fils, as the rows hold it; EUR and JPY as before (#2162).
 */
describe('Transactions overview: amounts to the currency’s own decimals (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails: string[] = [];
  let owner: E2eAccount;
  let expenseCategoryId: string;

  const store = 'ACME Store';
  const employer = 'Example Employer Ltd';
  const period = 'dateFrom=2026-05-01&dateTo=2026-05-31';

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const read = async (path: string) =>
    (await as(request(app.getHttpServer()).get(path)).expect(200)).body;

  /** A workspace of its own per currency: the workspace currency is cached once read. */
  const bookIn = async (currency: string, spent: number[], received: number[]) => {
    const email = `tx-overview-scale-${currency.toLowerCase()}-${stamp}@example.com`;
    emails.push(email);
    owner = await registerAccount(app, email, 'Member One');
    expenseCategoryId = (await read('/categories?type=expense'))[0].id;
    await dataSource.query('UPDATE workspaces SET currency = $2 WHERE id = $1', [
      owner.workspaceId,
      currency,
    ]);
    const repo = dataSource.getRepository(Transaction);
    const rows = [
      ...spent.map(amount => ({ amount, income: false })),
      ...received.map(amount => ({ amount, income: true })),
    ];
    for (const { amount, income } of rows) {
      await repo.save(
        repo.create({
          workspaceId: owner.workspaceId,
          transactionDate: new Date('2026-05-10'),
          counterpartyName: income ? employer : store,
          paymentPurpose: income ? employer : store,
          debit: income ? null : amount,
          credit: income ? amount : null,
          amount,
          currency,
          categoryId: income ? null : expenseCategoryId,
          transactionType: income ? TransactionType.INCOME : TransactionType.EXPENSE,
          isVerified: true,
        }),
      );
    }
  };

  /** What the pies and the income figure say for the month. */
  const figures = async () => {
    const overview = await read(`/transactions/overview?${period}`);
    const value = (slices: Slice[], name: string) =>
      slices.find(slice => slice.name.includes(name))?.value;
    return {
      category: overview.categories[0]?.value,
      store: value(overview.destinations, store),
      employer: value(overview.sources, employer),
      income: overview.income,
    };
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
  });

  afterAll(async () => {
    for (const email of emails) if (dataSource) await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  it('keeps the fils of KWD rows', async () => {
    await bookIn('KWD', [1.005, 2.671], [0.125, 0.006]);
    expect(await figures()).toEqual({
      category: 3.676,
      store: 3.676,
      employer: 0.131,
      income: 0.131,
    });
  });

  it('answers EUR to the cent and JPY as before', async () => {
    await bookIn('EUR', [10.25, 2.5], [100]);
    expect(await figures()).toEqual({
      category: 12.75,
      store: 12.75,
      employer: 100,
      income: 100,
    });
    await bookIn('JPY', [1250], [3000]);
    expect(await figures()).toEqual({
      category: 1250,
      store: 1250,
      employer: 3000,
      income: 3000,
    });
  });
});
