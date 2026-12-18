import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import { Schema } from 'effect';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { GoalWithProgress } from '../../src/contracts';
import { Transaction } from '../../src/entities/transaction.entity';
import { readCommitmentCurrencies } from '../../src/modules/forecast/paycheck-data';
import { GoalAlertsScheduler } from '../../src/modules/goal-alerts/goal-alerts.scheduler';
import { GoalAlertsService } from '../../src/modules/goal-alerts/goal-alerts.service';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * A goal someone marked done stays on the page, folded away, and stops counting as open:
 * no pace alerts, no money held for it, and a reopen brings it all back.
 */
describe('Goal marked done (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let account: E2eAccount;
  const emails: string[] = [];
  const server = () => app.getHttpServer();
  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', account.workspaceId);
  const decode = (body: unknown) =>
    Schema.decodeUnknownSync(GoalWithProgress, { onExcessProperty: 'error' })(body);

  /** Behind its pace, far from reached, with a date ahead: the goal the checks would act on. */
  async function behindGoal(name: string, currency = 'USD') {
    const created = await as(request(server()).post('/goals'))
      .send({ name, targetAmount: 1200, currency, targetDate: '2026-10-31' })
      .expect(201);
    const id = created.body.id as string;
    await dataSource.query(`UPDATE goals SET created_at = '2025-01-01' WHERE id = $1`, [id]);
    for (const month of ['02', '03', '04']) {
      await as(request(server()).post(`/goals/${id}/contributions`))
        .send({ amount: 100, contributionDate: `2026-${month}-05` })
        .expect(201);
    }
    return id;
  }

  const markDone = (id: string, completed: boolean) =>
    as(request(server()).put(`/goals/${id}`)).send({ completed }).expect(200);

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
  });

  // A workspace each: the alert sweep tells one goal a day, so goals of other cases would answer.
  beforeEach(async () => {
    const email = `goal-completed-${Date.now()}-${emails.length}@example.com`;
    emails.push(email);
    account = await registerAccount(app, email, 'Member One');
    await dataSource.query(`UPDATE workspaces SET currency = 'USD' WHERE id = $1`, [account.workspaceId]);
  });

  afterAll(async () => {
    for (const email of emails) await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  it('marks a goal done, keeps the first day on a repeat, lists it, and reopens it', async () => {
    const id = await behindGoal('ACME Kayak');

    const done = decode((await markDone(id, true)).body);
    expect(done.completedAt).not.toBeNull();
    expect(done.isReached).toBe(false);
    const again = decode((await markDone(id, true)).body);
    expect(again.completedAt).toBe(done.completedAt);

    const list = await as(request(server()).get('/goals')).expect(200);
    expect(list.body.find((goal: { id: string }) => goal.id === id)).toMatchObject({
      completedAt: done.completedAt,
    });

    const reopened = decode((await markDone(id, false)).body);
    expect(reopened.completedAt).toBeNull();
  });

  it('refuses anything but true or false', async () => {
    const id = await behindGoal('ACME Tent');
    await as(request(server()).put(`/goals/${id}`)).send({ completed: 'yes' }).expect(400);
  });

  it('sends no pace alert about a goal marked done, and judges it again once reopened', async () => {
    const alerts = app.get(GoalAlertsService);
    const id = await behindGoal('ACME Canoe');
    await markDone(id, true);
    const day = new Date('2026-05-10T09:00:00Z');

    expect(await alerts.checkWorkspace(account.workspaceId, day)).toBeNull();

    await markDone(id, false);
    expect(await alerts.checkWorkspace(account.workspaceId, day)).toBe(id);
  });

  it('leaves a workspace whose only dated goal is done out of the daily sweep', async () => {
    const alerts = app.get(GoalAlertsService);
    const checked = vi.spyOn(alerts, 'checkWorkspace').mockResolvedValue(null);
    const id = await behindGoal('ACME Kite');
    await markDone(id, true);

    await app.get(GoalAlertsScheduler).checkAll();
    expect(checked).not.toHaveBeenCalledWith(account.workspaceId);

    await markDone(id, false);
    await app.get(GoalAlertsScheduler).checkAll();
    expect(checked).toHaveBeenCalledWith(account.workspaceId);
    checked.mockRestore();
  });

  it('converts no currency for the paycheck plan for a goal marked done', async () => {
    const id = await behindGoal('ACME Bike', 'XTS');
    const currencies = () =>
      readCommitmentCurrencies(
        dataSource.getRepository(Transaction),
        account.workspaceId,
        '2026-05-10',
        false,
      );
    expect(await currencies()).toContain('XTS');

    await markDone(id, true);
    expect(await currencies()).not.toContain('XTS');
  });

  it('still counts a goal marked done as the goal step of Getting started', async () => {
    await markDone(await behindGoal('ACME Sofa'), true);

    const progress = await as(request(server()).get('/dashboard/setup-progress')).expect(200);

    expect(progress.body.hasGoal).toBe(true);
  });
});
