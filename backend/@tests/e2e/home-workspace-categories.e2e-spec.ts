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

/** A new Home workspace starts with the business-only system categories turned off. */
describe('Home workspace categories (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const email = `home-categories-${stamp}@example.com`;
  let owner: E2eAccount;

  const as = (req: request.Test, workspaceId = owner.workspaceId) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', workspaceId);
  const server = () => app.getHttpServer();

  const enabled = async (workspaceId: string): Promise<Record<string, boolean>> => {
    const res = await as(request(server()).get('/categories'), workspaceId).expect(200);
    return Object.fromEntries(res.body.map((c: { name: string; isEnabled: boolean }) => [c.name, c.isEnabled]));
  };
  const createWorkspace = async (name: string, profile?: 'home' | 'business'): Promise<string> =>
    (await as(request(server()).post('/workspaces')).send({ name, ...(profile && { profile }) }).expect(201))
      .body.id;
  const untilOff = async (workspaceId: string, name: string): Promise<Record<string, boolean>> => {
    for (let attempt = 0; attempt < 20; attempt++) {
      const now = await enabled(workspaceId);
      if (now[name] === false) return now;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    return enabled(workspaceId);
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, email, 'Home Categories Owner');
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('turns the business-only categories off in a new Home workspace, and keeps the rest', async () => {
    const home = await enabled(await createWorkspace(`Home ${stamp}`, 'home'));
    expect(home.Advertising).toBe(false);
    expect(home.Payroll).toBe(false);
    expect(home['Professional services']).toBe(false);
    expect(home.Groceries).toBe(true);
    expect(home.Salary).toBe(true);
    expect(home.Rent).toBe(true);
  });

  it('leaves a business workspace as it was', async () => {
    const business = await enabled(await createWorkspace(`Biz ${stamp}`, 'business'));
    expect(business.Advertising).toBe(true);
    expect(business.Payroll).toBe(true);
  });

  it('does the same when an empty workspace is switched to Home (onboarding)', async () => {
    const id = await createWorkspace(`Later ${stamp}`);
    expect((await enabled(id)).Advertising).toBe(true);
    await as(request(server()).patch(`/workspaces/${id}`), id).send({ profile: 'home' }).expect(200);
    expect((await untilOff(id, 'Advertising')).Advertising).toBe(false);
  });

  it('does not touch a workspace that already holds money', async () => {
    const id = await createWorkspace(`Busy ${stamp}`);
    const categories = await as(request(server()).get('/categories'), id).expect(200);
    const advertising = categories.body.find((c: { name: string }) => c.name === 'Advertising');
    await as(request(server()).post('/statements/manual-expense'), id)
      .field('amount', '20')
      .field('currency', 'USD')
      .field('merchant', 'ACME Ads')
      .field('categoryId', advertising.id)
      .field('date', new Date().toISOString().slice(0, 10))
      .expect(201);
    await as(request(server()).patch(`/workspaces/${id}`), id).send({ profile: 'home' }).expect(200);
    await new Promise(resolve => setTimeout(resolve, 600));
    expect((await enabled(id)).Advertising).toBe(true);
  });

  it('does not undo a category switched on after the workspace became Home', async () => {
    const id = await createWorkspace(`Again ${stamp}`);
    await as(request(server()).patch(`/workspaces/${id}`), id).send({ profile: 'home' }).expect(200);
    await untilOff(id, 'Advertising');
    const categories = await as(request(server()).get('/categories'), id).expect(200);
    const advertising = categories.body.find((c: { name: string }) => c.name === 'Advertising');
    await as(request(server()).put(`/categories/${advertising.id}`), id).send({ isEnabled: true }).expect(200);
    await as(request(server()).patch(`/workspaces/${id}`), id).send({ profile: 'home' }).expect(200);
    await new Promise(resolve => setTimeout(resolve, 600));
    expect((await enabled(id)).Advertising).toBe(true);
  });

  it('keeps a category a budget already points at', async () => {
    const id = await createWorkspace(`Budgeted ${stamp}`);
    const categories = await as(request(server()).get('/categories'), id).expect(200);
    const advertising = categories.body.find((c: { name: string }) => c.name === 'Advertising');
    await as(request(server()).post('/budgets'), id)
      .send({
        name: 'Ads',
        categoryId: advertising.id,
        limitAmount: 100,
        periodType: 'monthly',
        currency: 'USD',
      })
      .expect(201);
    await as(request(server()).patch(`/workspaces/${id}`), id).send({ profile: 'home' }).expect(200);
    expect((await untilOff(id, 'Payroll')).Payroll).toBe(false);
    expect((await enabled(id)).Advertising).toBe(true);
  });
});
