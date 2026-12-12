vi.mock('franc', () => ({
  franc: () => 'und',
}));

import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { User, UserRole } from '../../src/entities/user.entity';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/** A rate with nine decimals is stored as entered and converts with it (plan D2). */
describe('Exchange rate storage precision (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `storage-fx-${Date.now()}@example.com`;
  let owner: E2eAccount;
  // A code no provider knows, so the test never depends on the network.
  const EXOTIC = 'ZZY';
  const RATE = 0.000012345;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, email, 'Storage FX Owner');
    await dataSource.getRepository(User).update({ email }, { role: UserRole.ADMIN });
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('keeps 0.000012345 as entered and converts a billion units with it', async () => {
    await as(request(app.getHttpServer()).post('/exchange-rates/manual'))
      .send({ from: EXOTIC, to: 'USD', rate: RATE })
      .expect(201);

    const [stored] = await dataSource.query(
      `SELECT "rate"::text AS rate FROM "workspace_exchange_rates" WHERE "workspace_id" = $1 AND "base_currency" = $2`,
      [owner.workspaceId, EXOTIC],
    );
    expect(stored.rate).toBe('0.000012345000');

    const quoted = await as(
      request(app.getHttpServer()).get(`/exchange-rates?from=${EXOTIC}&to=USD`),
    ).expect(200);
    expect(quoted.body).toMatchObject({ rate: RATE, missing: false });

    const converted = await as(request(app.getHttpServer()).post('/exchange-rates/convert'))
      .send({ items: [{ amount: 1_000_000_000, currency: EXOTIC }], targetCurrency: 'USD' })
      .expect(201);
    // 1e9 x 0.000012345 = 12,345 (a rate cut to eight decimals would give 12,350).
    expect(converted.body.results[0].converted).toBe(12345);
  });
});
