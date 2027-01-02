import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { Transaction, TransactionType } from '../../src/entities/transaction.entity';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * "Someone owes me for this": the mark on an expense, the list per person, a
 * linked repayment closing it, a write-off, and another workspace seeing none.
 */
/** A date this many days back, so "older than 90 days" holds whenever the test runs. */
const daysAgo = (days: number) =>
  new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

describe('Owed to me (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = { owner: `owed-owner-${stamp}@example.com`, other: `owed-other-${stamp}@example.com` };
  let owner: E2eAccount;
  let other: E2eAccount;
  let categoryId: string;

  const as = (account: E2eAccount, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', account.workspaceId);
  const server = () => app.getHttpServer();

  async function bookExpense(amount: string, merchant: string, date: string) {
    const statement = await as(owner, request(server()).post('/statements/manual-expense'))
      .field('amount', amount)
      .field('currency', 'KZT')
      .field('merchant', merchant)
      .field('categoryId', categoryId)
      .field('date', date)
      .expect(201);
    const listed = await as(
      owner,
      request(server()).get(`/transactions?statementId=${statement.body.id}`),
    ).expect(200);
    return listed.body.data[0].id as string;
  }

  async function bookRepayment(amount: number, date: string) {
    const id = await bookExpense(String(amount), 'Payment from Guest One', date);
    await dataSource.getRepository(Transaction).update(id, {
      transactionType: TransactionType.INCOME,
      credit: amount,
      debit: null,
    });
    return id;
  }

  const listed = async (account: E2eAccount) =>
    (await as(account, request(server()).get('/owed-to-me')).expect(200)).body;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, emails.owner, 'Member One');
    other = await registerAccount(app, emails.other, 'Member Two');
    const categories = await as(owner, request(server()).get('/categories?type=expense')).expect(200);
    categoryId = categories.body[0].id;
  });

  afterAll(async () => {
    if (dataSource) {
      for (const email of Object.values(emails)) await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('lists what is owed per person and closes it as repayments are linked', async () => {
    const dinner = await bookExpense('100', 'ACME Bistro', daysAgo(20));
    await as(owner, request(server()).put(`/owed-to-me/transactions/${dinner}`))
      .send({ person: 'Guest One', amount: 40 })
      .expect(200);

    const first = await listed(owner);
    expect(first.people).toHaveLength(1);
    expect(first.people[0]).toMatchObject({ person: 'Guest One', currency: 'KZT', open: 40 });

    const partial = await bookRepayment(25, daysAgo(15));
    await as(owner, request(server()).post(`/transactions/${partial}/link-reimbursement`))
      .send({ expenseId: dinner })
      .expect(200);
    const stillOpen = (await listed(owner)).people[0];
    expect(stillOpen.open).toBe(15);
    expect(stillOpen.items[0].canWriteOff).toBe(false);

    const rest = await bookRepayment(15, daysAgo(10));
    await as(owner, request(server()).post(`/transactions/${rest}/link-reimbursement`))
      .send({ expenseId: dinner })
      .expect(200);
    expect((await listed(owner)).people).toHaveLength(0);

    const row = await as(owner, request(server()).get(`/owed-to-me/transactions/${dinner}`)).expect(200);
    expect(row.body.owed).toMatchObject({ amount: 40, open: 0 });
  });

  it('holds the amount to what the expense cost, and a write-off drops the debt from the list', async () => {
    const tickets = await bookExpense('60', 'ACME Tickets', daysAgo(120));
    await as(owner, request(server()).put(`/owed-to-me/transactions/${tickets}`))
      .send({ person: 'Guest Two', amount: 500 })
      .expect(200);
    const [guest] = (await listed(owner)).people;
    expect(guest.open).toBe(60);
    expect(guest.items[0].ageDays).toBeGreaterThan(90);
    expect(guest.items[0].canWriteOff).toBe(true);

    await as(owner, request(server()).post(`/owed-to-me/transactions/${tickets}/write-off`)).expect(200);
    expect((await listed(owner)).people).toHaveLength(0);
    const row = await as(owner, request(server()).get(`/owed-to-me/transactions/${tickets}`)).expect(200);
    expect(row.body.owed).toMatchObject({ writtenOff: true, canWriteOff: false });
  });

  const personNamed = async (name: string) =>
    (await listed(owner)).people.find((person: { person: string }) => person.person === name);
  const owedOn = async (id: string) =>
    (await as(owner, request(server()).get(`/owed-to-me/transactions/${id}`)).expect(200)).body.owed;

  it('holds the debt to the expense once the expense is lowered below it, so it can be closed (#1810)', async () => {
    const dinner = await bookExpense('60', 'Example Cafe', daysAgo(6));
    await as(owner, request(server()).put(`/owed-to-me/transactions/${dinner}`))
      .send({ person: 'Member Two', amount: 30 })
      .expect(200);
    await as(owner, request(server()).put(`/transactions/${dinner}`)).send({ debit: 20 }).expect(200);

    expect(await personNamed('Member Two')).toMatchObject({ open: 20 });
    expect(await owedOn(dinner)).toMatchObject({ amount: 20, open: 20 });

    const tooMuch = await bookRepayment(30, daysAgo(5));
    await as(owner, request(server()).post(`/transactions/${tooMuch}/link-reimbursement`))
      .send({ expenseId: dinner })
      .expect(409);

    const repaid = await bookRepayment(20, daysAgo(4));
    await as(owner, request(server()).post(`/transactions/${repaid}/link-reimbursement`))
      .send({ expenseId: dinner })
      .expect(200);
    expect(await personNamed('Member Two')).toBeUndefined();
    expect(await owedOn(dinner)).toMatchObject({ amount: 20, open: 0, writtenOff: false });
  });

  it('follows the cost through a bulk edit, gives the amount back when the cost rises, and drops it on a non-expense', async () => {
    const bakery = await bookExpense('50', 'Example Bakery', daysAgo(3));
    await as(owner, request(server()).put(`/owed-to-me/transactions/${bakery}`))
      .send({ person: 'Member Three', amount: 50 })
      .expect(200);

    await as(owner, request(server()).post('/transactions/bulk-update'))
      .send({ items: [{ id: bakery, updates: { debit: 25 } }] })
      .expect(200);
    expect(await personNamed('Member Three')).toMatchObject({ open: 25 });

    await as(owner, request(server()).put(`/transactions/${bakery}`)).send({ debit: 50 }).expect(200);
    expect(await personNamed('Member Three')).toMatchObject({ open: 50 });

    await as(owner, request(server()).put(`/transactions/${bakery}`))
      .send({ debit: null, credit: 50 })
      .expect(200);
    expect(await personNamed('Member Three')).toBeUndefined();
    expect(await owedOn(bakery)).toBeNull();
  });

  it('holds the debt to the whole expense after a split, whatever the order of its parts', async () => {
    for (const parts of [
      [10, 50],
      [50, 10],
    ]) {
      const dinner = await bookExpense('60', 'Example Grill', daysAgo(7));
      await as(owner, request(server()).put(`/owed-to-me/transactions/${dinner}`))
        .send({ person: 'Member Three', amount: 30 })
        .expect(200);
      await as(owner, request(server()).post(`/transactions/${dinner}/split`))
        .send({ parts: parts.map(amount => ({ amount, categoryId })) })
        .expect(200);
      expect(await owedOn(dinner)).toMatchObject({ amount: 30, open: 30 });
      await as(owner, request(server()).delete(`/owed-to-me/transactions/${dinner}`)).expect(200);
    }
  });

  it('holds a debt marked on an expense already split to all its parts (#1908)', async () => {
    const dinner = await bookExpense('60', 'ACME Grill', daysAgo(7));
    await as(owner, request(server()).post(`/transactions/${dinner}/split`))
      .send({ parts: [10, 50].map(amount => ({ amount, categoryId })) })
      .expect(200);
    await as(owner, request(server()).put(`/owed-to-me/transactions/${dinner}`))
      .send({ person: 'Member Three', amount: 30 })
      .expect(200);
    expect(await owedOn(dinner)).toMatchObject({ amount: 30, open: 30 });
    await as(owner, request(server()).delete(`/owed-to-me/transactions/${dinner}`)).expect(200);
  });

  it('keeps the debts on all parts of a split within what the split cost (#1908)', async () => {
    const dinner = await bookExpense('60', 'ACME Bistro', daysAgo(7));
    await as(owner, request(server()).post(`/transactions/${dinner}/split`))
      .send({ parts: [10, 50].map(amount => ({ amount, categoryId })) })
      .expect(200);
    const [second] = await dataSource.query(
      `SELECT id FROM transactions
        WHERE split_group_id = (SELECT split_group_id FROM transactions WHERE id = $1) AND id <> $1`,
      [dinner],
    );
    await as(owner, request(server()).put(`/owed-to-me/transactions/${second.id}`))
      .send({ person: 'Member Four', amount: 45 })
      .expect(200);
    await as(owner, request(server()).put(`/owed-to-me/transactions/${dinner}`))
      .send({ person: 'Member Three', amount: 60 })
      .expect(200);
    expect(await owedOn(second.id)).toMatchObject({ amount: 45 });
    expect(await owedOn(dinner)).toMatchObject({ amount: 15 });
    // Nothing left: the other parts hold the whole cost, which is what the answer says.
    await as(owner, request(server()).delete(`/owed-to-me/transactions/${dinner}`)).expect(200);
    await as(owner, request(server()).put(`/owed-to-me/transactions/${second.id}`))
      .send({ person: 'Member Four', amount: 60 })
      .expect(200);
    const refused = await as(owner, request(server()).put(`/owed-to-me/transactions/${dinner}`))
      .send({ person: 'Member Three', amount: 10 })
      .expect(400);
    expect(JSON.stringify(refused.body)).toContain('TRANSACTION_REIMBURSEMENT_OVER_COST');
    await as(owner, request(server()).delete(`/owed-to-me/transactions/${dinner}`)).expect(200);
    await as(owner, request(server()).delete(`/owed-to-me/transactions/${second.id}`)).expect(200);
  });

  it("never counts another workspace's row that shares the split's group id", async () => {
    const dinner = await bookExpense('60', 'Example Diner', daysAgo(7));
    await as(owner, request(server()).put(`/owed-to-me/transactions/${dinner}`))
      .send({ person: 'Member Three', amount: 30 })
      .expect(200);
    await as(owner, request(server()).post(`/transactions/${dinner}/split`))
      .send({ parts: [10, 50].map(amount => ({ amount, categoryId })) })
      .expect(200);
    // The second part lowered to 5: the expense now costs 15, below the 30 owed.
    await dataSource.query(
      `UPDATE transactions SET debit = 5
        WHERE split_group_id = (SELECT split_group_id FROM transactions WHERE id = $1) AND id <> $1`,
      [dinner],
    );
    // A restore keeps a group id it cannot map, so another workspace's row can carry it.
    const foreign = await bookExpense('1000', 'Example Foreign', daysAgo(7));
    await dataSource.query(
      `UPDATE transactions SET workspace_id = $1,
         split_group_id = (SELECT split_group_id FROM transactions WHERE id = $2) WHERE id = $3`,
      [other.workspaceId, dinner, foreign],
    );
    expect(await owedOn(dinner)).toMatchObject({ amount: 15, open: 15 });
    await as(owner, request(server()).delete(`/owed-to-me/transactions/${dinner}`)).expect(200);
  });

  it('leaves out a debt on an expense that counts nowhere, and gives it back with its statement (#2098)', async () => {
    const dinner = await bookExpense('80', 'ACME Steakhouse', daysAgo(12));
    await as(owner, request(server()).put(`/owed-to-me/transactions/${dinner}`))
      .send({ person: 'Guest Four', amount: 40 })
      .expect(200);
    const [{ statementId }] = await dataSource.query(
      'SELECT statement_id AS "statementId" FROM transactions WHERE id = $1',
      [dinner],
    );
    await as(owner, request(server()).post(`/statements/${statementId}/trash`)).expect(200);
    expect(await personNamed('Guest Four')).toBeUndefined();

    await as(owner, request(server()).post(`/statements/${statementId}/restore`)).expect(201);
    expect(await personNamed('Guest Four')).toMatchObject({ open: 40 });

    await dataSource.getRepository(Transaction).update(dinner, { isDuplicate: true });
    expect(await personNamed('Guest Four')).toBeUndefined();
    await dataSource.getRepository(Transaction).update(dinner, { isDuplicate: false });

    // A statement trashed before its rows were set aside: the trash alone leaves it out.
    await dataSource.query('UPDATE statements SET deleted_at = now() WHERE id = $1', [statementId]);
    expect(await personNamed('Guest Four')).toBeUndefined();
    await dataSource.query('UPDATE statements SET deleted_at = NULL WHERE id = $1', [statementId]);
    await as(owner, request(server()).delete(`/owed-to-me/transactions/${dinner}`)).expect(200);
  });

  it('keeps a debt listed while a copy of the expense counts in its place (#2098)', async () => {
    const dinner = await bookExpense('80', 'ACME Grill', daysAgo(13));
    const copy = await bookExpense('80', 'ACME Grill Bar', daysAgo(14));
    await as(owner, request(server()).put(`/owed-to-me/transactions/${dinner}`))
      .send({ person: 'Guest Five', amount: 40 })
      .expect(200);
    const rows = dataSource.getRepository(Transaction);
    // The marked row set aside, its copy standing in for it (as a trash does).
    await rows.update(dinner, { isDuplicate: true, duplicateOfId: copy });
    expect(await personNamed('Guest Five')).toMatchObject({ open: 40 });

    // Nothing counts once the stand-in is a duplicate too.
    await rows.update(copy, { isDuplicate: true });
    expect(await personNamed('Guest Five')).toBeUndefined();
    await as(owner, request(server()).delete(`/owed-to-me/transactions/${dinner}`)).expect(200);
  });

  it('follows the chain to the copy that counts, and lists a debt marked on both once (#2098)', async () => {
    const [first, second, third] = [
      await bookExpense('90', 'ACME Bistro', daysAgo(15)),
      await bookExpense('90', 'ACME Bistro Two', daysAgo(16)),
      await bookExpense('90', 'ACME Bistro Three', daysAgo(17)),
    ];
    await as(owner, request(server()).put(`/owed-to-me/transactions/${third}`))
      .send({ person: 'Guest Six', amount: 45 })
      .expect(200);
    const rows = dataSource.getRepository(Transaction);
    // The third points to the set-aside first, which points to the second, which counts.
    await rows.update(third, { isDuplicate: true, duplicateOfId: first });
    await rows.update(first, { isDuplicate: true, duplicateOfId: second });
    expect(await personNamed('Guest Six')).toMatchObject({ open: 45 });

    // The same debt marked again on the row that counts: listed there, not twice.
    await as(owner, request(server()).put(`/owed-to-me/transactions/${second}`))
      .send({ person: 'Guest Six', amount: 45 })
      .expect(200);
    expect(await personNamed('Guest Six')).toMatchObject({ open: 45 });
    for (const id of [second, third]) {
      await as(owner, request(server()).delete(`/owed-to-me/transactions/${id}`)).expect(200);
    }
  });

  it('is empty for another workspace, which cannot touch the expense either', async () => {
    const lunch = await bookExpense('30', 'ACME Cafe', daysAgo(9));
    await as(owner, request(server()).put(`/owed-to-me/transactions/${lunch}`))
      .send({ person: 'Guest Three', amount: 30 })
      .expect(200);
    expect((await listed(other)).people).toHaveLength(0);
    await as(other, request(server()).put(`/owed-to-me/transactions/${lunch}`))
      .send({ person: 'Guest Three', amount: 30 })
      .expect(404);
    await as(other, request(server()).delete(`/owed-to-me/transactions/${lunch}`)).expect(200);
    expect((await listed(owner)).people[0].items.map((item: { transactionId: string }) => item.transactionId)).toContain(lunch);
  });

  it('refuses an income row, a blank name and an amount under a cent', async () => {
    const income = await bookRepayment(10, daysAgo(8));
    await as(owner, request(server()).put(`/owed-to-me/transactions/${income}`))
      .send({ person: 'Guest One', amount: 10 })
      .expect(400);
    const expense = await bookExpense('10', 'ACME Kiosk', daysAgo(7));
    await as(owner, request(server()).put(`/owed-to-me/transactions/${expense}`))
      .send({ person: '   ', amount: 10 })
      .expect(400);
    await as(owner, request(server()).put(`/owed-to-me/transactions/${expense}`))
      .send({ person: 'Guest One', amount: 0.004 })
      .expect(400);
    await as(owner, request(server()).put(`/owed-to-me/transactions/${expense}`))
      .send({ person: '', amount: 10 })
      .expect(400);
  });
});
