import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { Transaction, TransactionType } from '../../src/entities/transaction.entity';
import { AddGoalPaceAlerts1796250600000 } from '../../src/migrations/1796250600000-AddGoalPaceAlerts';
import { GoalAlertsScheduler } from '../../src/modules/goal-alerts/goal-alerts.scheduler';
import { GoalAlertsService } from '../../src/modules/goal-alerts/goal-alerts.service';
import { GoalPaceService } from '../../src/modules/goals/goal-pace.service';
import { NotificationsService } from '../../src/modules/notifications/notifications.service';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/** A goal that will not make its date is told about once, in the plan's own figures, and taken back when it recovers. */
describe('Goal alerts (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let alerts: GoalAlertsService;
  let account: E2eAccount;
  const emails: string[] = [];
  const server = () => app.getHttpServer();
  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', account.workspaceId);

  /** The pace reads February through April; every goal here is older than that. */
  const DAY_1 = new Date('2026-05-10T09:00:00Z');
  const daysLater = (days: number) => new Date(DAY_1.getTime() + days * 86_400_000);

  interface GoalInput {
    name: string;
    target?: number;
    targetDate?: string;
    /** Put aside on the 5th of February, March and April. */
    monthly?: number;
    currency?: string;
  }

  async function makeGoal({
    name,
    target = 1200,
    targetDate = '2026-10-31',
    monthly = 100,
    currency = 'USD',
  }: GoalInput) {
    const created = await as(request(server()).post('/goals'))
      .send({ name, targetAmount: target, currency, targetDate })
      .expect(201);
    const id = created.body.id as string;
    await dataSource.query(`UPDATE goals SET created_at = '2025-01-01' WHERE id = $1`, [id]);
    for (const month of monthly ? ['02', '03', '04'] : []) await contribute(id, monthly, `2026-${month}-05`);
    return id;
  }

  const contribute = (goalId: string, amount: number, contributionDate: string) =>
    as(request(server()).post(`/goals/${goalId}/contributions`))
      .send({ amount, contributionDate })
      .expect(201);

  const row = (overrides: Partial<Transaction>) =>
    dataSource.getRepository(Transaction).save({
      workspaceId: account.workspaceId,
      counterpartyName: 'ACME Payroll',
      paymentPurpose: 'salary',
      currency: 'USD',
      transactionType: TransactionType.INCOME,
      isVerified: true,
      ...overrides,
    } as Transaction);
  const income = (day: string, amount: number) =>
    row({ transactionDate: new Date(`${day}T00:00:00`), amount, credit: amount, debit: null });

  const sent = async () =>
    (await dataSource.query(
      `SELECT type, title, message, entity_id AS "goalId" FROM notifications
       WHERE workspace_id = $1 AND type LIKE 'goal.%' ORDER BY created_at`,
      [account.workspaceId],
    )) as Array<{ type: string; title: string; message: string; goalId: string }>;
  const check = (at: Date) => alerts.checkWorkspace(account.workspaceId, at);

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    alerts = app.get(GoalAlertsService);
  });

  // Each case has a workspace of its own: one goal a day is the limit being tested.
  beforeEach(async () => {
    const email = `goal-alerts-${Date.now()}-${emails.length}@example.com`;
    emails.push(email);
    account = await registerAccount(app, email, 'Member One');
    await dataSource.query(`UPDATE workspaces SET currency = 'USD' WHERE id = $1`, [account.workspaceId]);
  });

  afterAll(async () => {
    for (const email of emails) await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  it('tells a goal that is behind once, with the figures of its plan card', async () => {
    const id = await makeGoal({ name: 'Kayak' });

    expect(await check(DAY_1)).toBe(id);
    expect(await check(daysLater(1))).toBeNull();
    expect(await check(daysLater(8))).toBeNull();

    // 900 left over May through October is 150 a month; at 100 it takes nine: January.
    const [only, ...rest] = await sent();
    expect(rest).toEqual([]);
    expect(only).toMatchObject({ type: 'goal.behind', goalId: id });
    // The text drops the year of a month in the current one ("January" from 2027 on); the alert
    // itself keeps the month whole.
    expect(only.message).toMatch(/\$100\.00, needed: \$150\.00\. Forecast: January(?: 2027)?\./);
    const [alert] = await dataSource.query('SELECT forecast_month FROM goal_pace_alerts WHERE goal_id = $1', [id]);
    expect(alert.forecast_month).toBe('2027-01');
  });

  it('says nothing about a goal on schedule, or one with no recent data', async () => {
    await makeGoal({ name: 'On schedule', target: 900 });
    const quiet = await makeGoal({ name: 'Old data', monthly: 0 });

    expect(await check(DAY_1)).toBeNull();

    // One counted row last month, and the silence about the second goal is over.
    await income('2026-04-10', 10);
    expect(await check(DAY_1)).toBe(quiet);
    expect((await sent()).map(n => n.type)).toEqual(['goal.stalled']);
  });

  it('says nothing to someone who puts aside exactly what the app asks for', async () => {
    // 1000 over the twelve months from February is 83.33 a month, four cents short in all.
    await makeGoal({ name: 'Exact saver', target: 1000, targetDate: '2027-01-31', monthly: 83.33 });

    expect(await check(DAY_1)).toBeNull();
  });

  it('says nothing to an exact saver in a currency without cents', async () => {
    await dataSource.query(`UPDATE workspaces SET currency = 'JPY' WHERE id = $1`, [account.workspaceId]);
    // 1 000 000 over twelve months is 83 333 a month, four yen short in all.
    const goal = { target: 1_000_000, targetDate: '2027-01-31', currency: 'JPY' };
    await makeGoal({ ...goal, name: 'Exact saver', monthly: 83_333 });
    expect(await check(DAY_1)).toBeNull();

    const late = await makeGoal({ ...goal, name: 'Late', monthly: 70_000 });
    expect(await check(DAY_1)).toBe(late);
  });

  it('calls a goal impossible only when every month has income', async () => {
    const id = await makeGoal({ name: 'House', target: 60000 });
    for (const month of ['03', '04']) await income(`2026-${month}-01`, 3000);
    await check(DAY_1);
    expect((await sent())[0]).toMatchObject({ type: 'goal.behind', goalId: id });

    await income('2026-02-01', 3000);
    expect(await check(daysLater(3))).toBeNull();
    expect(await check(daysLater(7))).toBe(id);
    const now = await sent();
    expect(now.map(n => n.type)).toEqual(['goal.not_feasible']);
    expect(now[0].message).toContain('free after budgets: $3,000.00');
  });

  it('tells one goal a day, the gravest first, and keeps both messages', async () => {
    const behind = await makeGoal({ name: 'Kayak' });
    const stalled = await makeGoal({ name: 'Piano', monthly: 0 });
    await income('2026-04-10', 10);

    expect(await check(DAY_1)).toBe(stalled);
    expect(await check(new Date(DAY_1.getTime() + 3_600_000))).toBeNull();
    expect(await check(daysLater(1))).toBe(behind);
    expect((await sent()).map(n => n.goalId)).toEqual([stalled, behind]);
  });

  it('tells it once when two backends check at the same time', async () => {
    await makeGoal({ name: 'Kayak' });

    const told = await Promise.all([check(DAY_1), check(DAY_1), check(DAY_1)]);

    expect(told.filter(Boolean)).toHaveLength(1);
    expect(await sent()).toHaveLength(1);
  });

  it('tells only the workspace the goal belongs to', async () => {
    await makeGoal({ name: 'Kayak' });
    const owner = account;
    const email = `goal-alerts-other-${Date.now()}@example.com`;
    emails.push(email);
    account = await registerAccount(app, email, 'Member Two');

    expect(await check(DAY_1)).toBeNull();
    expect(await alerts.checkWorkspace(owner.workspaceId, DAY_1)).not.toBeNull();

    expect(await sent()).toEqual([]);
    const told = await dataSource.query(
      `SELECT DISTINCT recipient_id FROM notifications WHERE workspace_id = $1 AND type LIKE 'goal.%'`,
      [owner.workspaceId],
    );
    expect(told).toEqual([{ recipient_id: owner.userId }]);
  });

  it('takes the message back once the goal is on schedule again', async () => {
    const id = await makeGoal({ name: 'Kayak' });
    await check(DAY_1);
    await contribute(id, 800, '2026-05-11');

    await check(daysLater(1));

    expect(await sent()).toEqual([]);
  });

  it('takes the message back when the goal is edited or deleted, and the week still holds', async () => {
    const id = await makeGoal({ name: 'Kayak' });
    const until = async (count: number) => {
      for (let i = 0; i < 40 && (await sent()).length !== count; i++)
        await new Promise(r => setTimeout(r, 50));
      expect(await sent()).toHaveLength(count);
    };
    await check(DAY_1);

    await as(request(server()).put(`/goals/${id}`)).send({ targetDate: '2026-09-30' }).expect(200);
    await until(0);
    expect(await check(daysLater(2))).toBeNull();
    expect(await check(daysLater(7))).toBe(id);

    await as(request(server()).delete(`/goals/${id}`));
    await until(0);
    expect(await check(daysLater(20))).toBeNull();
  });

  it('takes "is not growing" back once money comes in', async () => {
    const id = await makeGoal({ name: 'Piano', monthly: 0 });
    await income('2026-04-10', 10);
    expect(await check(DAY_1)).toBe(id);

    await contribute(id, 50, '2026-05-11');
    await check(daysLater(1));

    expect(await sent()).toEqual([]);
  });

  it('counts only whole months, and not the one the goal was made in', async () => {
    const still = await makeGoal({ name: 'Piano', monthly: 0 });
    const young = await makeGoal({ name: 'Lisbon', target: 900, monthly: 0 });
    await dataSource.query(`UPDATE goals SET created_at = '2026-03-20' WHERE id = ANY($1)`, [[still, young]]);
    await income('2026-04-10', 10);
    // 130 a month is needed and April brought it; averaged with March it would be 65.
    await contribute(young, 130, '2026-04-05');

    expect(await check(DAY_1)).toBe(still);
    expect((await sent())[0].message).toContain('last complete months (1)');
    expect(await check(daysLater(1))).toBeNull();
  });

  it('says it once to someone who puts the same sum aside every month', async () => {
    const late = await makeGoal({ name: 'Kayak' });
    await contribute(late, 100, '2026-05-05');
    expect(await check(DAY_1)).toBe(late);

    expect(await check(new Date('2026-06-01T09:00:00Z'))).toBeNull();
    expect(await sent()).toHaveLength(1);
  });

  it('keeps the message of a goal one month late when that month is paid in', async () => {
    // 700 left over six months at 100: one late, and after May's 100 it only just seems to fit.
    const id = await makeGoal({ name: 'Kayak', target: 1000 });
    expect(await check(new Date('2026-05-01T09:00:00Z'))).toBe(id);
    await contribute(id, 100, '2026-05-05');

    expect(await check(DAY_1)).toBeNull();
    expect(await check(new Date('2026-06-01T09:00:00Z'))).toBeNull();
    expect(await sent()).toHaveLength(1);
  });

  it('keeps "cannot make its date" while a month of income is only missing', async () => {
    const id = await makeGoal({ name: 'House', target: 60000 });
    for (const month of ['02', '03', '04']) await income(`2026-${month}-01`, 3000);
    expect(await check(DAY_1)).toBe(id);
    await contribute(id, 100, '2026-05-05');

    expect(await check(new Date('2026-06-02T09:00:00Z'))).toBeNull();
    expect((await sent()).map(n => n.type)).toEqual(['goal.not_feasible']);
    await income('2026-05-01', 3000);
    expect(await check(new Date('2026-06-03T09:00:00Z'))).toBeNull();
  });

  it('names no month for a goal centuries away, and goes on to the next one', async () => {
    const far = await makeGoal({ name: 'Dream house', target: 3_000_000, monthly: 10 });
    const kayak = await makeGoal({ name: 'Kayak' });

    const told = [await check(DAY_1), await check(daysLater(1))];

    expect(told.sort()).toEqual([far, kayak].sort());
    expect((await sent()).find(n => n.goalId === far)?.message).toContain('Forecast: > 100 years.');
  });

  it('does not wait another day when the sweep runs a moment earlier than last week', async () => {
    const id = await makeGoal({ name: 'Tent', targetDate: '2026-05-10' });
    expect(await check(new Date(DAY_1.getTime() + 60_000))).toBe(id);

    expect(await check(daysLater(1))).toBeNull();
    expect(await check(daysLater(7))).toBe(id);
    expect((await sent()).map(n => n.type)).toEqual(['goal.overdue']);
  });

  it('takes "will miss its date" back when the date is long past', async () => {
    const id = await makeGoal({ name: 'Tent', targetDate: '2026-05-31' });
    expect(await check(DAY_1)).toBe(id);

    expect(await check(new Date('2026-06-20T09:00:00Z'))).toBeNull();
    expect(await sent()).toEqual([]);
  });

  it('tries again when the message could not be sent', async () => {
    const id = await makeGoal({ name: 'Kayak' });
    const failing = vi
      .spyOn(app.get(NotificationsService), 'create')
      .mockRejectedValue(new Error('database is away'));
    await expect(check(DAY_1)).rejects.toThrow('database is away');
    failing.mockRestore();

    expect(await check(daysLater(1))).toBe(id);
    expect(await sent()).toHaveLength(1);
  });

  it('leaves no message about a goal deleted while it was being written', async () => {
    const id = await makeGoal({ name: 'Kayak' });
    const notifications = app.get(NotificationsService);
    const create = notifications.createForWorkspaceMembers.bind(notifications);
    const slow = vi.spyOn(notifications, 'createForWorkspaceMembers').mockImplementationOnce(async payload => {
      await as(request(server()).delete(`/goals/${id}`));
      return create(payload);
    });

    expect(await check(DAY_1)).toBeNull();
    slow.mockRestore();
    expect(await sent()).toEqual([]);
  });

  it('tells again when a graver message could not be sent and took the old one with it', async () => {
    const id = await makeGoal({ name: 'House', target: 60000 });
    for (const month of ['03', '04']) await income(`2026-${month}-01`, 3000);
    expect(await check(DAY_1)).toBe(id);
    await income('2026-02-01', 3000);
    const failing = vi
      .spyOn(app.get(NotificationsService), 'create')
      .mockRejectedValue(new Error('database is away'));
    await expect(check(daysLater(7))).rejects.toThrow('database is away');
    failing.mockRestore();

    expect(await check(daysLater(8))).toBe(id);
    expect((await sent()).map(n => n.type)).toEqual(['goal.not_feasible']);
  });

  it('tells again when the goal is back to what the lost message replaced', async () => {
    const id = await makeGoal({ name: 'House', target: 60000 });
    for (const month of ['03', '04']) await income(`2026-${month}-01`, 3000);
    expect(await check(DAY_1)).toBe(id);
    const extra = await income('2026-02-01', 3000);
    const failing = vi
      .spyOn(app.get(NotificationsService), 'create')
      .mockRejectedValue(new Error('database is away'));
    await expect(check(daysLater(7))).rejects.toThrow('database is away');
    failing.mockRestore();
    await dataSource.getRepository(Transaction).delete(extra.id);

    expect(await check(daysLater(8))).toBe(id);
    expect((await sent()).map(n => n.type)).toEqual(['goal.behind']);
  });

  it.each(['the goal was edited meanwhile', 'the old message could not be removed'])(
    'leaves no old message behind when %s and the goal then recovers',
    async reason => {
      const id = await makeGoal({ name: 'House', target: 60000 });
      for (const month of ['03', '04']) await income(`2026-${month}-01`, 3000);
      expect(await check(DAY_1)).toBe(id);
      await income('2026-02-01', 3000);

      if (reason.startsWith('the goal')) {
        // A new cover changes the goal without changing its terms, so nothing else takes the message back.
        const pace = app.get(GoalPaceService);
        const assess = pace.assess.bind(pace);
        const slow = vi.spyOn(pace, 'assess').mockImplementation(async (...args) => {
          const assessment = await assess(...args);
          await dataSource.query('UPDATE goals SET updated_at = now() WHERE id = $1', [id]);
          return assessment;
        });
        expect(await check(daysLater(7))).toBeNull();
        slow.mockRestore();
      } else {
        const failing = vi
          .spyOn(app.get(NotificationsService), 'removeForWorkspace')
          .mockRejectedValue(new Error('database is away'));
        await expect(check(daysLater(7))).rejects.toThrow('database is away');
        failing.mockRestore();
        expect(await sent()).toHaveLength(1);
      }
      // 400 left at 100 a month, with six months to go.
      await contribute(id, 59_300, '2026-05-17');
      await check(daysLater(8));

      expect(await sent()).toEqual([]);
    },
  );

  it.each(['deleted', 'edited'])('says nothing about a goal %s after it was assessed', async change => {
    const id = await makeGoal({ name: 'Kayak' });
    // The goals are assessed one by one: the last one takes its time.
    await makeGoal({ name: 'On schedule', target: 900 });
    const pace = app.get(GoalPaceService);
    const assess = pace.assess.bind(pace);
    const slow = vi.spyOn(pace, 'assess').mockImplementation(async (goalId, workspaceId, at) => {
      if (goalId !== id) {
        const goal = request(server());
        if (change === 'deleted') await as(goal.delete(`/goals/${id}`));
        else await as(goal.put(`/goals/${id}`)).send({ targetAmount: 900 }).expect(200);
        await new Promise(r => setTimeout(r, 200));
      }
      return assess(goalId, workspaceId, at);
    });
    expect(await check(DAY_1)).toBeNull();
    slow.mockRestore();

    expect(await sent()).toEqual([]);
    expect(await check(daysLater(1))).toBeNull();
    expect(await sent()).toEqual([]);
  });

  it('gives the plan card the verdict it goes by', async () => {
    const late = await makeGoal({ name: 'Kayak' });
    const fine = await makeGoal({ name: 'On schedule', target: 900 });
    // The card is read today: move the fixed months next to it.
    await dataSource.query(
      `UPDATE goal_contributions SET contribution_date = date_trunc('month', now())::date
         - make_interval(months => 5 - extract(month FROM contribution_date)::int) + interval '4 days'
       WHERE goal_id = ANY($1)`,
      [[late, fine]],
    );
    await dataSource.query(
      `UPDATE goals SET target_date = (date_trunc('month', now()) + interval '6 months - 1 day')::date
       WHERE id = ANY($1)`,
      [[late, fine]],
    );
    const card = async (id: string) =>
      (await as(request(server()).get(`/goals/${id}/plan`)).expect(200)).body;

    expect(await card(late)).toMatchObject({ verdict: 'behind' });
    expect(await card(fine)).toMatchObject({ status: expect.any(String), verdict: 'fine' });
  });

  it('mentions a date that has just passed, and not one long gone', async () => {
    await makeGoal({ name: 'Long gone', targetDate: '2026-04-01' });
    const passed = await makeGoal({ name: 'Tent', targetDate: '2026-05-08' });

    expect(await check(DAY_1)).toBe(passed);
    expect(await check(daysLater(1))).toBeNull();
    const [only] = await sent();
    expect(only.type).toBe('goal.overdue');
    expect(only.message).toContain('Left to save: $900.00.');
  });

  it('adds the category that is far above its usual month', async () => {
    const category = await as(request(server()).post('/categories'))
      .send({ name: 'Canoe rental', type: 'expense' })
      .expect(201);
    const spend = (day: string, amount: number) =>
      row({
        transactionDate: new Date(`${day}T00:00:00`),
        transactionType: TransactionType.EXPENSE,
        counterpartyName: 'ACME Store',
        paymentPurpose: 'purchase',
        amount,
        debit: amount,
        credit: null,
        categoryId: category.body.id,
      });
    for (const month of ['2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04'])
      await spend(`${month}-01`, 400);
    await spend('2026-05-03', 900);
    // Members other than its owner may not learn of a private row, not even as part of a sum.
    await row({
      ...(await spend('2026-05-04', 5000)),
      isPrivate: true,
    });
    await makeGoal({ name: 'Kayak' });

    await check(DAY_1);

    expect((await sent())[0].message).toMatch(
      /Separately: spending on “Canoe rental” since May 1(, 2026)? is \$900\.00, a usual month is about \$400\.00\.$/,
    );
  });

  it('follows the switch of its own, whatever the sweep finds', async () => {
    await makeGoal({ name: 'Kayak' });
    const off = { inApp: false, email: false, telegram: false, push: false };
    await as(request(server()).patch('/notifications/preferences')).send({ channels: { goalPace: off } }).expect(200);

    await check(DAY_1);

    expect(await sent()).toEqual([]);
  });

  it('leaves demo workspaces out of the daily sweep', async () => {
    await makeGoal({ name: 'Kayak' });
    const mine = vi.spyOn(alerts, 'checkWorkspace').mockResolvedValue(null);
    const seen = () => mine.mock.calls.some(([id]) => id === account.workspaceId);

    await app.get(GoalAlertsScheduler).checkAll();
    expect(seen()).toBe(true);

    mine.mockClear();
    await dataSource.query('UPDATE workspaces SET demo_of_user_id = $2 WHERE id = $1', [
      account.workspaceId,
      account.userId,
    ]);
    await app.get(GoalAlertsScheduler).checkAll();
    expect(seen()).toBe(false);
    mine.mockRestore();
    await dataSource.query('UPDATE workspaces SET demo_of_user_id = NULL WHERE id = $1', [account.workspaceId]);
  });

  it('copies the channels budget alerts use, and undoes it', async () => {
    const migration = new AddGoalPaceAlerts1796250600000();
    const phone = { inApp: true, email: false, telegram: true, push: true };
    const runner = dataSource.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      await runner.query('DELETE FROM notification_preferences WHERE user_id = $1', [account.userId]);
      await migration.down(runner);
      await runner.query(
        `INSERT INTO notification_preferences (user_id, workspace_updated, channels) VALUES ($1, false, $2)`,
        [account.userId, JSON.stringify({ workspaceUpdated: phone })],
      );
      await migration.up(runner);
      const read = () =>
        runner.query('SELECT * FROM notification_preferences WHERE user_id = $1', [account.userId]);
      expect((await read())[0]).toMatchObject({
        goal_pace: false,
        channels: { workspaceUpdated: phone, goalPace: phone },
      });
      await migration.down(runner);
      expect((await read())[0].channels).toEqual({ workspaceUpdated: phone });
      expect((await read())[0]).not.toHaveProperty('goal_pace');
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
    }
  });
});
