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
 * A balance history kept in a spreadsheet often writes its currency as a
 * sign or a word ("₸", "тг", "kzt") rather than a code. Stored as written,
 * that row had no exchange rate and blanked the whole net worth.
 */
describe('Balance history currency written as a sign (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `balance-currency-sign-${Date.now()}@example.com`;
  let owner: E2eAccount;
  let fixedAssetsId: string;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();
  const daysAgo = (days: number) => {
    const date = new Date();
    date.setDate(date.getDate() - days);
    return date.toISOString().slice(0, 10);
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);

    owner = await registerAccount(app, email, 'Member One');
    await as(request(server()).patch(`/workspaces/${owner.workspaceId}`))
      .send({ currency: 'KZT' })
      .expect(200);
    const accounts = await as(request(server()).get('/reports/balance/accounts')).expect(200);
    fixedAssetsId = findAccountId(accounts.body, 'ASSET_FIXED') ?? '';
    expect(fixedAssetsId).toBeTruthy();
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('stores the code a sign, a word or a lower-case code stands for, and net worth stays readable', async () => {
    const amount = 7500;
    const csv = [
      'Date,Balance,Currency',
      `${daysAgo(7)},${amount},kzt`,
      `${daysAgo(6)},${amount},тг`,
      `${daysAgo(5)},${amount},₸`,
    ].join('\n');

    await as(request(server()).post(`/reports/balance/accounts/${fixedAssetsId}/history`))
      .attach('file', Buffer.from(csv, 'utf8'), 'history.csv')
      .expect(201);

    const history = await as(
      request(server()).get(`/reports/balance/accounts/${fixedAssetsId}/history`),
    ).expect(200);
    expect(history.body.map((point: { currency: string }) => point.currency)).toEqual([
      'KZT',
      'KZT',
      'KZT',
    ]);

    const netWorth = await as(request(server()).get('/reports/net-worth')).expect(200);
    expect(netWorth.body.missingRates).toEqual([]);
    expect(netWorth.body.current).toBe(amount);
  });
});

function findAccountId(sheet: unknown, code: string): string | undefined {
  const found: string[] = [];
  const walk = (node: unknown) => {
    if (Array.isArray(node)) {
      node.forEach(walk);
    } else if (node && typeof node === 'object') {
      const record = node as Record<string, unknown>;
      if (record.code === code && typeof record.id === 'string') {
        found.push(record.id);
      }
      Object.values(record).forEach(walk);
    }
  };
  walk(sheet);
  return found[0];
}
