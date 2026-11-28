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

/**
 * Habits: a member marks one purchase with a habit, and every purchase of the
 * same payee, past and future, carries it, until they say "not this payee".
 * Nobody else in the workspace sees the habit.
 */
describe('Habits (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = {
    author: `habits-author-${stamp}@example.com`,
    partner: `habits-partner-${stamp}@example.com`,
  };
  let author: E2eAccount;
  let partner: E2eAccount;
  const KIOSK = `Example Kiosk ${stamp}`;
  const BAKERY = `Example Bakery ${stamp}`;
  const ids: Record<string, string> = {};
  const today = new Date().toISOString().slice(0, 10);

  const as = (account: E2eAccount, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', author.workspaceId);
  const server = () => app.getHttpServer();

  async function book(amount: number, merchant: string, date = today): Promise<string> {
    const statement = await as(author, request(server()).post('/statements/manual-expense'))
      .field('amount', String(amount))
      .field('currency', 'USD')
      .field('merchant', merchant)
      .field('categoryId', ids.category)
      .field('date', date)
      .expect(201);
    const listed = await as(
      author,
      request(server()).get(`/transactions?statementId=${statement.body.id}`),
    ).expect(200);
    return listed.body.data[0].id;
  }

  const tagsOf = async (transactionId: string, account = author) =>
    (
      await as(account, request(server()).get(`/transactions/${transactionId}/tags`)).expect(200)
    ).body.map((tag: { id: string }) => tag.id);

  const habits = async (account = author) =>
    (await as(account, request(server()).get('/habits')).expect(200)).body;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);

    author = await registerAccount(app, emails.author, 'Member One');
    partner = await registerAccount(app, emails.partner, 'Member Two');
    await as(author, request(server()).patch(`/workspaces/${author.workspaceId}`))
      .send({ currency: 'USD' })
      .expect(200);
    const invite = await as(
      author,
      request(server()).post(`/workspaces/${author.workspaceId}/invitations`),
    )
      .send({ email: partner.email, role: 'admin', permissions: { canEditStatements: true } })
      .expect(201);
    await request(server())
      .post(`/workspaces/invitations/${invite.body.invitation.token}/accept`)
      .set('Authorization', `Bearer ${partner.token}`)
      .expect(200);
    ids.category = (
      await as(author, request(server()).post('/categories'))
        .send({ name: `Treats ${stamp}`, type: 'expense' })
        .expect(201)
    ).body.id;
  });

  afterAll(async () => {
    await deleteUserByEmail(dataSource, emails.partner);
    await deleteUserByEmail(dataSource, emails.author);
    await app.close();
  });

  it('creates a private habit with an icon', async () => {
    const created = await as(author, request(server()).post('/habits'))
      .send({ name: 'Smoking', icon: 'lucide:cigarette' })
      .expect(201);
    ids.habit = created.body.id;
    expect(created.body).toMatchObject({
      name: 'Smoking',
      icon: 'lucide:cigarette',
      kind: 'habit',
      isPrivate: true,
    });
    expect((await habits()).map((habit: { id: string }) => habit.id)).toEqual([ids.habit]);
  });

  it('marks every purchase of a payee once one is marked, the past ones too', async () => {
    ids.oldKiosk = await book(7, KIOSK, `${today.slice(0, 7)}-01`);
    ids.bakery = await book(4, BAKERY);
    ids.kiosk = await book(9, KIOSK);

    await as(author, request(server()).put(`/transactions/${ids.kiosk}/tags`))
      .send({ tagIds: [ids.habit] })
      .expect(200);

    expect(await tagsOf(ids.oldKiosk)).toEqual([ids.habit]);
    expect(await tagsOf(ids.bakery)).toEqual([]);
  });

  it('marks a new purchase of a remembered payee as it arrives', async () => {
    ids.newKiosk = await book(5, KIOSK);
    expect(await tagsOf(ids.newKiosk)).toEqual([ids.habit]);
  });

  it('counts the month and lists the remembered payee', async () => {
    const [habit] = await habits();
    expect(habit.thisMonth).toBe(21);
    expect(habit.lastDate).toBe(today);
    expect(habit.daysSince).toBe(0);
    expect(habit.payees.map((payee: { name: string }) => payee.name)).toEqual([
      expect.stringContaining('Example Kiosk'),
    ]);
    ids.kioskPayee = habit.payees[0].id;
  });

  it('is nobody else’s: the partner sees no habit and cannot change it', async () => {
    expect(await habits(partner)).toEqual([]);
    expect(await tagsOf(ids.kiosk, partner)).toEqual([]);
    await as(partner, request(server()).patch(`/habits/${ids.habit}`))
      .send({ name: 'Renamed' })
      .expect(404);
    await as(partner, request(server()).delete(`/habits/${ids.habit}/payees/${ids.kioskPayee}`))
      .expect(404);
  });

  it('forgets a payee on request and comes off its purchases', async () => {
    await as(author, request(server()).delete(`/habits/${ids.habit}/payees/${ids.kioskPayee}`))
      .expect(200);
    expect(await tagsOf(ids.kiosk)).toEqual([]);
    expect(await tagsOf(ids.oldKiosk)).toEqual([]);
    const later = await book(3, KIOSK);
    expect(await tagsOf(later)).toEqual([]);
    const [habit] = await habits();
    expect(habit.payees).toEqual([]);
    expect(habit.thisMonth).toBe(0);
  });

  it('refuses a habit with a blank name', async () => {
    await as(author, request(server()).post('/habits')).send({ name: '   ' }).expect(400);
  });
});
