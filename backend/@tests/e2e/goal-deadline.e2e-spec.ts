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

/** A deadline can be taken off a goal: null removes it, a missing field leaves it. */
describe('Goal deadline (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `goal-deadline-${Date.now()}@example.com`;
  let owner: E2eAccount;
  const server = () => app.getHttpServer();
  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, email, 'Member One');
  });

  afterAll(async () => {
    await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  it('keeps the date when the field is left out, and removes it on null', async () => {
    const created = await as(request(server()).post('/goals'))
      .send({ name: 'Kayak', targetAmount: 1000, currency: 'USD', targetDate: '2099-06-30' })
      .expect(201);
    const goal = `/goals/${created.body.id as string}`;
    const dateAfter = async (body: object) => {
      await as(request(server()).put(goal)).send(body).expect(200);
      return (await as(request(server()).get(goal)).expect(200)).body.targetDate;
    };

    expect(await dateAfter({ name: 'Canoe' })).toBe('2099-06-30');
    expect(await dateAfter({ targetDate: null })).toBeNull();
  });
});
