import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import { Schema } from 'effect';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { GoalDetail, GoalPurchaseCandidates, GoalWithProgress } from '../../src/contracts';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/** The purchase that finished a goal: suggested, linked, and shown as "Bought for". */
describe('Purchase that finished a goal (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = {
    owner: `goal-purchase-owner-${stamp}@example.com`,
    partner: `goal-purchase-partner-${stamp}@example.com`,
    stranger: `goal-purchase-stranger-${stamp}@example.com`,
  };
  let owner: E2eAccount;
  let partner: E2eAccount;
  let stranger: E2eAccount;
  let ownerMemberId: string;
  let categoryId: string;
  const today = new Date().toISOString().slice(0, 10);

  const server = () => app.getHttpServer();
  const as = (account: E2eAccount, req: request.Test, workspaceId = owner.workspaceId) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', workspaceId);
  const decode = <S extends Schema.Top>(schema: S, body: unknown) =>
    Schema.decodeUnknownSync(schema as never, { onExcessProperty: 'error' })(body) as S['Type'];

  async function goal(name: string, body: Record<string, unknown> = {}): Promise<string> {
    const res = await as(owner, request(server()).post('/goals'))
      .send({ name, targetAmount: 1000, currency: 'EUR', ...body })
      .expect(201);
    return res.body.id;
  }

  const markDone = async (id: string, completed = true) =>
    decode(
      GoalWithProgress,
      (await as(owner, request(server()).put(`/goals/${id}`)).send({ completed }).expect(200)).body,
    );

  /** A hand-entered expense; answers the created row's id and what the endpoint said. */
  async function spend(amount: number, fields: Record<string, string> = {}, account = owner) {
    const workspaceId = account === stranger ? stranger.workspaceId : owner.workspaceId;
    const categories = await as(
      account,
      request(server()).get('/categories?type=expense'),
      workspaceId,
    ).expect(200);
    const req = as(account, request(server()).post('/statements/manual-expense'), workspaceId);
    const all = {
      amount: String(amount),
      currency: 'EUR',
      merchant: `ACME Store ${amount}`,
      date: today,
      categoryId: account === stranger ? categories.body[0].id : categoryId,
      allowDuplicates: 'true',
      ...fields,
    };
    for (const [key, value] of Object.entries(all)) req.field(key, value);
    const res = await req.expect(201);
    const [row] = await dataSource.query('SELECT id FROM transactions WHERE statement_id = $1', [
      res.body.id,
    ]);
    return { id: row.id as string, statementId: res.body.id as string, body: res.body };
  }

  const link = (transactionId: string, goalId: string | null) =>
    as(owner, request(server()).put(`/transactions/${transactionId}/goal`)).send({ goalId });

  const candidates = async (goalId: string, account = owner) =>
    decode(
      GoalPurchaseCandidates,
      (
        await as(account, request(server()).get(`/goals/${goalId}/purchase-candidates`)).expect(200)
      ).body,
    ).map(row => row.id);

  const detail = async (id: string, account = owner) =>
    decode(GoalDetail, (await as(account, request(server()).get(`/goals/${id}`)).expect(200)).body);

  const listed = async (id: string, account = owner) =>
    decode(
      GoalWithProgress,
      (await as(account, request(server()).get('/goals')).expect(200)).body.find(
        (row: { id: string }) => row.id === id,
      ),
    );

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
  });

  // A workspace each: the suggestions read every recent expense of it.
  beforeEach(async () => {
    for (const email of Object.values(emails)) await deleteUserByEmail(dataSource, email);
    owner = await registerAccount(app, emails.owner, 'Member One');
    partner = await registerAccount(app, emails.partner, 'Member Two');
    stranger = await registerAccount(app, emails.stranger, 'Member Three');
    await dataSource.query(`UPDATE workspaces SET currency = 'EUR' WHERE id = ANY($1::uuid[])`, [
      [owner.workspaceId, stranger.workspaceId],
    ]);
    const invite = await as(
      owner,
      request(server()).post(`/workspaces/${owner.workspaceId}/invitations`),
    )
      .send({ email: partner.email, role: 'admin' })
      .expect(201);
    await request(server())
      .post(`/workspaces/invitations/${invite.body.invitation.token}/accept`)
      .set('Authorization', `Bearer ${partner.token}`)
      .expect(200);
    const [member] = await dataSource.query(
      'SELECT id FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
      [owner.workspaceId, owner.userId],
    );
    ownerMemberId = member.id;
    const categories = await as(owner, request(server()).get('/categories?type=expense')).expect(200);
    categoryId = categories.body[0].id;
  });

  afterAll(async () => {
    if (dataSource) {
      for (const email of Object.values(emails)) await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('suggests close expenses, links one, and leaves spending figures as they were', async () => {
    const id = await goal('ACME Camera');
    const near = await spend(980);
    const further = await spend(700);
    await spend(40);
    await spend(5000);
    await markDone(id);
    expect(await candidates(id)).toEqual([near.id, further.id]);
    expect((await listed(id)).purchase).toBeUndefined();

    const figures = async () => ({
      dashboard: (
        await as(owner, request(server()).get('/dashboard?range=month')).expect(200)
      ).body.snapshot,
      budgets: (await as(owner, request(server()).get('/budgets')).expect(200)).body,
    });
    await as(owner, request(server()).post('/budgets'))
      .send({ name: 'ACME Gear', limitAmount: 3000, categoryId, periodType: 'monthly' })
      .expect(201);
    const before = await figures();
    await link(near.id, id).expect(200);
    expect(await figures()).toEqual(before);

    expect((await listed(id)).purchase).toEqual({
      amount: 980,
      date: today,
      statementId: near.statementId,
      receiptId: null,
    });
    expect((await detail(id)).purchase?.amount).toBe(980);
    expect(await candidates(id)).toEqual([further.id]);

    await link(further.id, id).expect(200);
    expect((await listed(id)).purchase?.amount).toBe(1680);
  });

  it("does not draw a purchase as that month's money taken back", async () => {
    const id = await goal('ACME Tent');
    const earlier = new Date(Date.now() - 45 * 86_400_000).toISOString().slice(0, 10);
    const row = await spend(980, { date: earlier });
    await markDone(id);
    await link(row.id, id).expect(200);
    const month = await as(
      owner,
      request(server()).get(`/goals?month=${earlier.slice(0, 7)}`),
    ).expect(200);
    expect(month.body.map((goal: { id: string }) => goal.id)).not.toContain(id);
    expect((await listed(id)).purchase?.amount).toBe(980);
  });

  it('leaves a skipped goal done with nothing linked, and reopens one with a purchase', async () => {
    const skipped = await goal('ACME Tent');
    await markDone(skipped);
    const done = await listed(skipped);
    expect(done.completedAt).not.toBeNull();
    expect(done.purchase).toBeUndefined();
    expect((await detail(skipped)).contributions).toEqual([]);

    const row = await spend(1000);
    await link(row.id, skipped).expect(200);
    // Nothing was put aside: the line says what was paid, not a negative saving.
    expect((await listed(skipped)).purchase?.amount).toBe(1000);
    const reopened = await markDone(skipped, false);
    expect(reopened.completedAt).toBeNull();
    expect(reopened.purchase).toBeUndefined();
    expect((await detail(skipped)).contributions).toHaveLength(1);
  });

  it("counts a purchase in another currency in the goal's", async () => {
    await as(owner, request(server()).post('/exchange-rates/manual'))
      .send({ from: 'USD', to: 'EUR', rate: 0.5, date: today })
      .expect(201);
    const id = await goal('ACME Bike');
    const row = await spend(1900, { currency: 'USD' });
    await markDone(id);
    expect(await candidates(id)).toEqual([row.id]);
    await link(row.id, id).expect(200);
    expect((await listed(id)).purchase?.amount).toBe(950);
  });

  it('links the purchase of a done goal following an account, not of an open one', async () => {
    const wallet = await as(owner, request(server()).post('/wallets'))
      .send({ name: 'ACME Savings', type: 'savings', currency: 'EUR', initialBalance: 1200 })
      .expect(201);
    const id = await goal('ACME Flat', { walletId: wallet.body.id });
    const row = await spend(1000);

    const refused = await link(row.id, id).expect(409);
    expect(refused.body.error.code).toBe('GOAL_FOLLOWS_ACCOUNT');
    await markDone(id);
    await link(row.id, id).expect(200);
    expect((await listed(id)).purchase?.amount).toBe(1000);
  });

  it("never suggests or names another member's private row, nor another workspace's", async () => {
    const id = await goal('ACME Sofa');
    const hidden = await spend(990);
    const elsewhere = await spend(1000, {}, stranger);
    await dataSource.query(
      'UPDATE transactions SET is_private = true, owner_member_id = $2 WHERE id = $1',
      [hidden.id, ownerMemberId],
    );
    await markDone(id);
    expect(await candidates(id)).toEqual([hidden.id]);
    expect(await candidates(id, partner)).toEqual([]);
    await as(stranger, request(server()).get(`/goals/${id}/purchase-candidates`), stranger.workspaceId)
      .expect(404);
    expect(await candidates(id)).not.toContain(elsewhere.id);

    await link(hidden.id, id).expect(200);
    expect((await listed(id)).purchase?.statementId).toBe(hidden.statementId);
    // The amount and day count for everybody, as in every total; what it was does not.
    expect((await listed(id, partner)).purchase).toEqual({
      amount: 990,
      date: today,
      statementId: null,
      receiptId: null,
    });
    const seen = await detail(id, partner);
    expect(JSON.stringify(seen)).not.toContain('ACME Store');
    expect(seen.contributions?.[0].transaction).toMatchObject({
      statementId: null,
      receiptId: null,
    });
  });

  it('neither suggests nor adds up duplicate, pending or trashed rows', async () => {
    const id = await goal('ACME Kayak');
    const duplicate = await spend(1001);
    const pending = await spend(1002);
    const trashed = await spend(1003);
    const spoil = async () => {
      await dataSource.query('UPDATE transactions SET is_duplicate = true WHERE id = $1', [
        duplicate.id,
      ]);
      await dataSource.query('UPDATE transactions SET is_pending = true WHERE id = $1', [pending.id]);
      await dataSource.query('UPDATE statements SET deleted_at = now() WHERE id = $1', [
        trashed.statementId,
      ]);
    };
    await markDone(id);
    for (const row of [duplicate, pending, trashed]) await link(row.id, id).expect(200);
    expect((await listed(id)).purchase?.amount).toBe(3006);
    await spoil();
    expect((await listed(id)).purchase).toBeUndefined();
    for (const row of [duplicate, pending, trashed]) {
      await dataSource.query('DELETE FROM goal_contributions WHERE transaction_id = $1', [row.id]);
    }
    expect(await candidates(id)).toEqual([]);
  });

  it('links the expense added from the question, and keeps one it cannot link', async () => {
    const id = await goal('ACME Canoe');
    await markDone(id);
    const added = await spend(800, { goalId: id });
    expect(added.body.goalLinked).toBe(true);
    expect((await listed(id)).purchase?.amount).toBe(800);

    const lost = await spend(810, { goalId: '00000000-0000-4000-8000-000000000000' });
    expect(lost.body.goalLinked).toBe(false);
  });
});
