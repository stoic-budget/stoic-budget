import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { BackupDataService } from '../../src/modules/backups/backup-data.service';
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
  let backups: BackupDataService;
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

  async function book(
    amount: number,
    merchant: string,
    date = today,
    account = author,
  ): Promise<string> {
    const statement = await as(account, request(server()).post('/statements/manual-expense'))
      .field('amount', String(amount))
      .field('currency', 'USD')
      .field('merchant', merchant)
      .field('categoryId', ids.category)
      .field('date', date)
      .expect(201);
    const listed = await as(
      account,
      request(server()).get(`/transactions?statementId=${statement.body.id}`),
    ).expect(200);
    return listed.body.data[0].id;
  }

  const tagsOf = async (transactionId: string, account = author) =>
    (
      await as(account, request(server()).get(`/transactions/${transactionId}/tags`)).expect(200)
    ).body.map((tag: { id: string }) => tag.id);

  /** Every tag on a row, whoever's: what the database holds, not what one member sees. */
  const storedTagsOf = async (transactionId: string): Promise<string[]> =>
    (
      await dataSource.query(
        'SELECT tag_id FROM transaction_tags WHERE transaction_id = $1 ORDER BY tag_id',
        [transactionId],
      )
    ).map((row: { tag_id: string }) => row.tag_id);
  const payeeOf = async (transactionId: string): Promise<string> =>
    (await dataSource.query('SELECT payee_id FROM transactions WHERE id = $1', [transactionId]))[0]
      .payee_id;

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
    backups = moduleFixture.get(BackupDataService);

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
    const forgotten = await as(
      author,
      request(server()).delete(`/habits/${ids.habit}/payees/${ids.kioskPayee}`),
    ).expect(200);
    expect([...forgotten.body.transactionIds].sort()).toEqual(
      [ids.oldKiosk, ids.kiosk, ids.newKiosk].sort(),
    );
    expect(forgotten.body.receiptIds).toEqual([]);
    expect(await tagsOf(ids.kiosk)).toEqual([]);
    expect(await tagsOf(ids.oldKiosk)).toEqual([]);
    const later = await book(3, KIOSK);
    expect(await tagsOf(later)).toEqual([]);
    const [habit] = await habits();
    expect(habit.payees).toEqual([]);
    expect(habit.thisMonth).toBe(0);
  });

  it('undoes a forget: the payee and exactly the rows that came off get the habit back', async () => {
    const forgotten = {
      transactionIds: [ids.oldKiosk, ids.kiosk, ids.newKiosk],
      receiptIds: [],
    };
    // A row of another payee slipped into the list stays as it was.
    await as(author, request(server()).post(`/habits/${ids.habit}/payees`))
      .send({ payeeId: ids.kioskPayee, ...forgotten, transactionIds: [...forgotten.transactionIds, ids.bakery] })
      .expect(201);
    expect(await tagsOf(ids.kiosk)).toEqual([ids.habit]);
    expect(await tagsOf(ids.oldKiosk)).toEqual([ids.habit]);
    expect(await tagsOf(ids.bakery)).toEqual([]);
    const [habit] = await habits();
    expect(habit.payees.map((payee: { id: string }) => payee.id)).toEqual([ids.kioskPayee]);
    // Somebody else cannot undo it for them.
    await as(partner, request(server()).post(`/habits/${ids.habit}/payees`))
      .send({ payeeId: ids.kioskPayee, ...forgotten })
      .expect(404);
    // Forgotten again for the tests below.
    await as(author, request(server()).delete(`/habits/${ids.habit}/payees/${ids.kioskPayee}`))
      .expect(200);
  });

  it('leaves another member’s private row alone, and forgetting keeps every other tag', async () => {
    const CAFE = `Example Cafe ${stamp}`;
    const cafe = await book(6, CAFE);
    // The partner's own private row: straight in, the state is what matters here.
    const secret = await book(8, CAFE, today, partner);
    await dataSource.query(
      `UPDATE transactions SET is_private = true,
         owner_member_id = (SELECT id FROM workspace_members WHERE workspace_id = $2 AND user_id = $3)
       WHERE id = $1`,
      [secret, author.workspaceId, partner.userId],
    );
    const shared = (
      await as(author, request(server()).post('/tags')).send({ name: `Shared ${stamp}` }).expect(201)
    ).body.id;
    const partnerHabit = (
      await as(partner, request(server()).post('/habits')).send({ name: 'Coffee' }).expect(201)
    ).body.id;
    await as(partner, request(server()).put(`/transactions/${cafe}/tags`))
      .send({ tagIds: [partnerHabit] })
      .expect(200);
    await as(author, request(server()).put(`/transactions/${cafe}/tags`))
      .send({ tagIds: [ids.habit, shared] })
      .expect(200);
    // A receipt of the row marked with the habit too: forgetting takes it off there as well.
    const [receipt] = await dataSource.query(
      `INSERT INTO receipts (user_id, workspace_id, subject, sender, received_at, transaction_id)
       VALUES ($1, $2, 'Example receipt', 'scan', now(), $3) RETURNING id`,
      [author.userId, author.workspaceId, cafe],
    );
    await as(author, request(server()).put(`/receipts/${receipt.id}/tags`))
      .send({ tagIds: [ids.habit] })
      .expect(200);

    // The partner's private row of the same payee never carries the author's habit.
    expect(await storedTagsOf(secret)).not.toContain(ids.habit);
    expect(await storedTagsOf(secret)).toContain(partnerHabit);

    const cafePayee = await payeeOf(cafe);
    await as(author, request(server()).delete(`/habits/${ids.habit}/payees/${cafePayee}`))
      .expect(200);
    expect(await storedTagsOf(cafe)).toEqual([shared, partnerHabit].sort());
    const onReceipt = await dataSource.query(
      'SELECT 1 FROM receipt_tags WHERE receipt_id = $1 AND tag_id = $2',
      [receipt.id, ids.habit],
    );
    expect(onReceipt).toEqual([]);
    await dataSource.query('DELETE FROM receipts WHERE id = $1', [receipt.id]);
  });

  it('marks a row moved to a remembered payee by hand', async () => {
    await as(author, request(server()).put(`/transactions/${ids.bakery}/tags`))
      .send({ tagIds: [ids.habit] })
      .expect(200);
    const deli = await book(5, `Example Deli ${stamp}`);
    await as(author, request(server()).put(`/transactions/${deli}/payee`))
      .send({ payeeId: await payeeOf(ids.bakery) })
      .expect(200);
    expect(await tagsOf(deli)).toEqual([ids.habit]);
  });

  it('keeps remembering a payee merged into another', async () => {
    const DINER = `Example Diner ${stamp}`;
    const diner = await payeeOf(await book(2, DINER));
    await as(author, request(server()).post(`/payees/${diner}/merge`))
      .send({ sourceIds: [await payeeOf(ids.bakery)] })
      .expect(201);
    const habit = (await habits()).find((one: { id: string }) => one.id === ids.habit);
    expect(habit.payees.map((payee: { id: string }) => payee.id)).toEqual([diner]);
    expect(await tagsOf(await book(3, DINER))).toEqual([ids.habit]);
  });

  it('marks every past purchase of a merged payee the habit remembers (#2107)', async () => {
    const remembered = await book(4, `Example Bistro ${stamp}`);
    await as(author, request(server()).put(`/transactions/${remembered}/tags`))
      .send({ tagIds: [ids.habit] })
      .expect(200);
    const grill = await book(6, `Example Grill ${stamp}`);
    const snack = await book(2, `Example Snack ${stamp}`);

    // The remembered payee joins another: that one's past purchase is now the habit's too.
    await as(author, request(server()).post(`/payees/${await payeeOf(grill)}/merge`))
      .send({ sourceIds: [await payeeOf(remembered)] })
      .expect(201);
    expect(await tagsOf(grill)).toEqual([ids.habit]);

    // Another payee joins the remembered one: its past purchase is the habit's too.
    await as(author, request(server()).post(`/payees/${await payeeOf(grill)}/merge`))
      .send({ sourceIds: [await payeeOf(snack)] })
      .expect(201);
    expect(await tagsOf(snack)).toEqual([ids.habit]);
  });

  it('leaves a purchase taken out of the habit by hand out of it when its payee merges (#2107)', async () => {
    const kept = await book(41, `Example Deli ${stamp}`);
    const unmarked = await book(47, `Example Deli ${stamp}`);
    const other = await book(43, `Example Kiosk ${stamp}`);
    const setTags = (id: string, tagIds: string[]) =>
      as(author, request(server()).put(`/transactions/${id}/tags`)).send({ tagIds }).expect(200);
    await setTags(kept, [ids.habit]);
    await setTags(unmarked, []);

    // A payee with no habit joins the remembered one, then the remembered one joins another.
    await as(author, request(server()).post(`/payees/${await payeeOf(kept)}/merge`))
      .send({ sourceIds: [await payeeOf(other)] })
      .expect(201);
    expect(await tagsOf(unmarked)).toEqual([]);
    const target = await book(29, `Example Market ${stamp}`);
    await as(author, request(server()).post(`/payees/${await payeeOf(target)}/merge`))
      .send({ sourceIds: [await payeeOf(kept)] })
      .expect(201);
    expect(await tagsOf(unmarked)).toEqual([]);
    expect(await tagsOf(target)).toEqual([ids.habit]);
  });

  it('marks every source of a merge of several payees, and leaves a purchase out when both sides remember the habit (#2107)', async () => {
    const setTags = (id: string, tagIds: string[]) =>
      as(author, request(server()).put(`/transactions/${id}/tags`)).send({ tagIds }).expect(200);
    const remembered = await book(51, `Example Cafe ${stamp}`);
    const plain = await book(53, `Example Bakery ${stamp}`);
    const target = await book(57, `Example Diner ${stamp}`);
    await setTags(remembered, [ids.habit]);

    // Two payees merge into a third at once: the one the habit didn't remember gets it too.
    await as(author, request(server()).post(`/payees/${await payeeOf(target)}/merge`))
      .send({ sourceIds: [await payeeOf(remembered), await payeeOf(plain)] })
      .expect(201);
    expect(await tagsOf(plain)).toEqual([ids.habit]);
    expect(await tagsOf(target)).toEqual([ids.habit]);

    // Both payees remembered: a purchase taken out by hand stays out after the merge.
    const out = await book(59, `Example Cafe Two ${stamp}`);
    const other = await book(61, `Example Cafe Three ${stamp}`);
    await setTags(out, [ids.habit]);
    await setTags(other, [ids.habit]);
    const extra = await book(63, `Example Cafe Two ${stamp}`);
    await setTags(extra, []);
    await as(author, request(server()).post(`/payees/${await payeeOf(other)}/merge`))
      .send({ sourceIds: [await payeeOf(out)] })
      .expect(201);
    expect(await tagsOf(extra)).toEqual([]);
    expect(await tagsOf(out)).toEqual([ids.habit]);
  });

  it('keeps the payees a habit remembers out of a backup', async () => {
    const [remembered] = await dataSource.query('SELECT 1 FROM habit_payees WHERE tag_id = $1', [
      ids.habit,
    ]);
    expect(remembered).toBeDefined();
    const { collections } = await backups.collect(author.workspaceId);
    const rows = (collections.habit_payees ?? []) as Array<{ tagId: string }>;
    expect(rows.some(row => row.tagId === ids.habit)).toBe(false);
  });

  it('counts days without from the last purchase, not from a refund of it (#1892)', async () => {
    const habitId = (
      await as(author, request(server()).post('/habits'))
        .send({ name: 'Vaping', icon: 'lucide:cloud' })
        .expect(201)
    ).body.id;
    const SHOP = `ACME Store ${stamp}`;
    const PRICE = 30;
    const boughtOn = new Date(Date.parse(`${today}T00:00:00Z`) - 10 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const bought = await book(PRICE, SHOP, boughtOn);
    await as(author, request(server()).put(`/transactions/${bought}/tags`))
      .send({ tagIds: [habitId] })
      .expect(200);
    // The shop pays it back today: income booked to the expense category, a refund.
    const refund = await book(PRICE, SHOP);
    await dataSource.query(
      "UPDATE transactions SET transaction_type = 'income', credit = debit, debit = NULL WHERE id = $1",
      [refund],
    );
    expect(await tagsOf(refund)).toEqual([habitId]);

    const habit = (await habits()).find((one: { id: string }) => one.id === habitId);
    expect(habit.lastDate).toBe(boughtOn);
    expect(habit.daysSince).toBe(10);
    // Each month counts its purchase less its refund: nothing when both fall in one month.
    const net = (month: string) =>
      (boughtOn.startsWith(month) ? PRICE : 0) - (today.startsWith(month) ? PRICE : 0);
    expect(habit.thisMonth).toBe(net(today.slice(0, 7)));
    const boughtMonth = habit.months.find(
      (one: { month: string }) => one.month === boughtOn.slice(0, 7),
    );
    expect(boughtMonth.amount).toBe(net(boughtOn.slice(0, 7)));
  });

  it('refuses a habit with a blank name', async () => {
    await as(author, request(server()).post('/habits')).send({ name: '   ' }).expect(400);
  });
});
