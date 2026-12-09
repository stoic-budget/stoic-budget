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

/** A three-decimal currency is kept to the fils in balance snapshots and data entries (plan D3). */
describe('Snapshot and data entry storage precision (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `storage-amounts-${Date.now()}@example.com`;
  let owner: E2eAccount;
  let accountId: string;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, email, 'Storage Amounts Owner');
    // The accounts are seeded on the first read.
    await as(request(server()).get('/reports/balance/accounts')).expect(200);
    const [account] = await dataSource.query(
      `SELECT "id" FROM "balance_accounts" WHERE "workspace_id" = $1 AND "code" = 'ASSET_FIXED'`,
      [owner.workspaceId],
    );
    accountId = account.id;
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  const snapshotAmount = async (date: string) => {
    const [row] = await dataSource.query(
      `SELECT "amount"::text AS amount FROM "balance_snapshots" WHERE "account_id" = $1 AND "snapshot_date" = $2`,
      [accountId, date],
    );
    return row.amount;
  };

  it('stores a KWD balance to the fils and refuses a third decimal in USD', async () => {
    await as(request(server()).put('/reports/balance/snapshot'))
      .send({ accountId, amount: 12.345, currency: 'KWD', date: '2026-02-01' })
      .expect(200);
    expect(await snapshotAmount('2026-02-01')).toBe('12.3450');

    await as(request(server()).put('/reports/balance/snapshot'))
      .send({ accountId, amount: 12.345, currency: 'USD', date: '2026-02-02' })
      .expect(400);

    await as(request(server()).put('/reports/balance/snapshot'))
      .send({ accountId, amount: 12.35, currency: 'USD', date: '2026-02-03' })
      .expect(200);
    expect(await snapshotAmount('2026-02-03')).toBe('12.3500');
  });

  it('keeps a KWD data entry to the fils and a USD one to cents', async () => {
    const kwd = await as(request(server()).post('/data-entry'))
      .send({ type: 'cash', date: '2026-02-01', amount: 7.125, currency: 'KWD' })
      .expect(201);
    const usd = await as(request(server()).post('/data-entry'))
      .send({ type: 'cash', date: '2026-02-01', amount: 7.125, currency: 'USD' })
      .expect(201);
    expect(Number(kwd.body.amount)).toBe(7.125);
    expect(Number(usd.body.amount)).toBe(7.13);
    const [stored] = await dataSource.query(`SELECT "amount"::text AS amount FROM "data_entries" WHERE id = $1`, [
      kwd.body.id,
    ]);
    expect(stored.amount).toBe('7.1250');
  });
});
