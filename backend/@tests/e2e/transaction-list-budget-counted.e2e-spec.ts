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

type RowBudget = { state: 'counted'; budgets: { id: string; name: string }[] } | { state: 'out' | 'later' } | null;

/**
 * The All transactions list says where each row stands with the budgets, by the
 * rule their spent figures follow: counted (and by which budget), out as it
 * stands, or counted once a waiting state clears; null when no budget covers it.
 */
describe('Transaction list: where a row stands with the budgets (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const email = `budget-counted-${stamp}@example.com`;
  let owner: E2eAccount;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();
  const day = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const today = () => day(new Date());

  /** Books an expense in the category and answers its row id. */
  async function book(categoryId: string, amount: number, merchant: string, date = today()): Promise<string> {
    const created = await as(request(server()).post('/statements/manual-expense'))
      .field('amount', String(amount))
      .field('currency', 'USD')
      .field('merchant', merchant)
      .field('categoryId', categoryId)
      .field('date', date)
      .expect(201);
    const [row] = await dataSource.query('SELECT id FROM transactions WHERE statement_id = $1', [
      created.body.id,
    ]);
    return row.id;
  }

  const setRow = (id: string, assignments: string) =>
    dataSource.query(`UPDATE transactions SET ${assignments} WHERE id = $1`, [id]);

  /** Puts the row's statement in a reading state: `processing` (still read) or `error` (failed). */
  const setStatementOf = (id: string, status: 'processing' | 'error') =>
    dataSource.query(
      'UPDATE statements SET status = $2 WHERE id = (SELECT statement_id FROM transactions WHERE id = $1)',
      [id, status],
    );

  /** Moves the row's statement to the trash, as the documents list does. */
  async function trashStatementOf(id: string): Promise<void> {
    const [row] = await dataSource.query('SELECT statement_id FROM transactions WHERE id = $1', [id]);
    await as(request(server()).delete(`/statements/${row.statement_id}`)).expect(204);
  }

  async function category(name: string, parentId?: string): Promise<string> {
    const created = await as(request(server()).post('/categories'))
      .send({ name: `${name} ${stamp}`, type: 'expense', ...(parentId ? { parentId } : {}) })
      .expect(201);
    return created.body.id;
  }

  async function budget(name: string, categoryId: string, window: object = {}): Promise<string> {
    const created = await as(request(server()).post('/budgets'))
      .send({ name, categoryId, limitAmount: 1000, periodType: 'monthly', currency: 'USD', ...window })
      .expect(201);
    return created.body.id;
  }

  async function budgetOf(): Promise<Map<string, RowBudget>> {
    const list = await as(request(server()).get('/transactions'))
      .query({ running_balance: '1', limit: 200 })
      .expect(200);
    return new Map(list.body.data.map((row: { id: string; budget: RowBudget }) => [row.id, row.budget]));
  }

  const spent = async (budgetId: string) =>
    Number((await as(request(server()).get(`/budgets/${budgetId}`)).expect(200)).body.spentAmount);

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, email, 'Member One');
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('names the budget only for rows its spent figure counts, and says why for the rest', async () => {
    const groceries = await category('Groceries');
    const budgetId = await budget('Groceries monthly', groceries);
    const named = { state: 'counted', budgets: [{ id: budgetId, name: 'Groceries monthly' }] };

    const expense = await book(groceries, 70, 'ACME Store - Weekly shop');
    const transfer = await book(groceries, 500, 'To savings');
    await setRow(transfer, "transfer_pair_id = gen_random_uuid(), transfer_pair_kind = 'transfer'");
    const leftOut = await book(groceries, 900, 'ACME Store - Fridge');
    await as(request(server()).put(`/transactions/${leftOut}`))
      .send({ excludedFromBudgets: true })
      .expect(200);
    // A returned purchase: income booked to the spending category, taken off the spent figure.
    const refund = await book(groceries, 10, 'ACME Store - Return');
    await as(request(server()).put(`/transactions/${refund}`))
      .send({ debit: 0, credit: 10, categoryId: groceries })
      .expect(200);
    // Not confirmed yet: it counts once confirmed, unless it is out for good anyway.
    const waiting = await book(groceries, 25, 'ACME Store - Not confirmed');
    await setRow(waiting, 'is_verified = false');
    const waitingTransfer = await book(groceries, 200, 'To savings, not confirmed');
    await setRow(waitingTransfer, "is_verified = false, transfer_pair_id = gen_random_uuid(), transfer_pair_kind = 'transfer'");
    const waitingLeftOut = await book(groceries, 60, 'ACME Store - Gift, not confirmed');
    await setRow(waitingLeftOut, 'is_verified = false, excluded_from_budgets = true');

    const rows = await budgetOf();

    expect({
      expense: rows.get(expense),
      transfer: rows.get(transfer),
      leftOut: rows.get(leftOut),
      refund: rows.get(refund),
      waiting: rows.get(waiting),
      waitingTransfer: rows.get(waitingTransfer),
      waitingLeftOut: rows.get(waitingLeftOut),
    }).toEqual({
      expense: named,
      transfer: { state: 'out' },
      leftOut: { state: 'out' },
      refund: named,
      waiting: { state: 'later' },
      waitingTransfer: { state: 'out' },
      waitingLeftOut: { state: 'out' },
    });
    // The same rows as the budget's own figure: 70 spent, less the 10 returned.
    expect(await spent(budgetId)).toBe(60);
  });

  it('says "later" for a row that waits on a linked row or its statement, then counts it', async () => {
    const travel = await category('Travel');
    const budgetId = await budget('Travel monthly', travel);

    const leg = await book(travel, 300, 'Sent leg');
    const fee = await book(travel, 3, 'Transfer fee');
    await setRow(fee, `transfer_fee_of_id = '${leg}'`);
    await setRow(leg, 'is_pending = true');

    const expense = await book(travel, 50, 'ACME Air - Seat');
    const repaid = await book(travel, 20, 'ACME Air - Seat paid back');
    await setRow(repaid, `transaction_type = 'income', debit = 0, credit = 20, reimbursement_of_id = '${expense}'`);
    await setRow(expense, 'is_verified = false');

    const onReading = await book(travel, 11, 'ACME Rail - Still reading');
    const [{ statement_id: statementId, status }] = await dataSource.query(
      'SELECT s.id AS statement_id, s.status FROM transactions t JOIN statements s ON s.id = t.statement_id WHERE t.id = $1',
      [onReading],
    );
    await dataSource.query(`UPDATE statements SET status = 'processing' WHERE id = $1`, [statementId]);

    const waitingIds = { fee, repaid, onReading };
    const before = await budgetOf();
    expect(Object.fromEntries(Object.entries(waitingIds).map(([key, id]) => [key, before.get(id)]))).toEqual({
      fee: { state: 'later' },
      repaid: { state: 'later' },
      onReading: { state: 'later' },
    });

    await setRow(leg, 'is_pending = false');
    await setRow(expense, 'is_verified = true');
    await dataSource.query('UPDATE statements SET status = $2 WHERE id = $1', [statementId, status]);
    const after = await budgetOf();
    for (const id of Object.values(waitingIds)) {
      expect(after.get(id)).toEqual({ state: 'counted', budgets: [{ id: budgetId, name: 'Travel monthly' }] });
    }
  });

  it('says "Not in budgets" for a row on a failed statement, or tied to a row on one', async () => {
    const tools = await category('Tools');
    await budget('Tools monthly', tools);

    const onFailed = await book(tools, 13, 'ACME Tools - Unreadable');
    await setStatementOf(onFailed, 'error');
    const leg = await book(tools, 300, 'Sent leg on a failed file');
    const fee = await book(tools, 3, 'Fee of that leg');
    await setRow(fee, `transfer_fee_of_id = '${leg}'`);
    await setStatementOf(leg, 'error');
    const expense = await book(tools, 50, 'ACME Tools - Drill on a failed file');
    const repaid = await book(tools, 20, 'ACME Tools - Drill paid back');
    await setRow(repaid, `transaction_type = 'income', debit = 0, credit = 20, reimbursement_of_id = '${expense}'`);
    await setStatementOf(expense, 'error');

    const rows = await budgetOf();

    expect({ onFailed: rows.get(onFailed), fee: rows.get(fee), repaid: rows.get(repaid) }).toEqual({
      onFailed: { state: 'out' },
      fee: { state: 'out' },
      repaid: { state: 'out' },
    });
  });

  it('says "later" for a suspected copy and "Not in budgets" for one confirmed as a copy', async () => {
    const garden = await category('Garden');
    await budget('Garden monthly', garden);
    const original = await book(garden, 30, 'ACME Garden - Seeds');
    const suspected = await book(garden, 30, 'ACME Garden - Seeds, again');
    await setRow(suspected, `is_duplicate = true, is_verified = false, duplicate_of_id = '${original}'`);
    const confirmed = await book(garden, 30, 'ACME Garden - Seeds, third time');
    await setRow(confirmed, `is_duplicate = true, is_verified = true, duplicate_of_id = '${original}'`);

    const rows = await budgetOf();

    expect({ suspected: rows.get(suspected), confirmed: rows.get(confirmed) }).toEqual({
      suspected: { state: 'later' },
      confirmed: { state: 'out' },
    });
  });

  it('says "Not in budgets" for a refund or fee whose row is a confirmed copy', async () => {
    const paint = await category('Paint');
    const budgetId = await budget('Paint monthly', paint);

    const expense = await book(paint, 50, 'ACME Paint - Roller, a copy');
    const refund = await book(paint, 20, 'ACME Paint - Roller paid back');
    await setRow(refund, `transaction_type = 'income', debit = 0, credit = 20, reimbursement_of_id = '${expense}'`);
    await setRow(expense, 'is_duplicate = true, is_verified = true');
    const leg = await book(paint, 300, 'Sent leg, a copy');
    const fee = await book(paint, 3, 'Fee of that copy');
    await setRow(fee, `transfer_fee_of_id = '${leg}'`);
    await setRow(leg, 'is_duplicate = true, is_verified = true');
    // A fee of a leg that is only suspected waits with it.
    const suspectedLeg = await book(paint, 200, 'Sent leg, maybe a copy');
    const suspectedFee = await book(paint, 2, 'Fee of the maybe-copy');
    await setRow(suspectedFee, `transfer_fee_of_id = '${suspectedLeg}'`);
    await setRow(suspectedLeg, 'is_duplicate = true, is_verified = false');

    const rows = await budgetOf();

    expect({
      refund: rows.get(refund),
      fee: rows.get(fee),
      suspectedFee: rows.get(suspectedFee),
    }).toEqual({
      refund: { state: 'out' },
      fee: { state: 'out' },
      suspectedFee: { state: 'later' },
    });
    expect(await spent(budgetId)).toBe(0);
  });

  it('says "Not in budgets" for a copy merged by hand, which Review never asks about', async () => {
    const hoses = await category('Hoses');
    const budgetId = await budget('Hoses monthly', hoses);
    const keep = await book(hoses, 40, 'ACME Garden - Hose');
    const copy = await book(hoses, 40, 'ACME Garden - Hose, copy');
    await setRow(copy, 'is_verified = false');
    const fee = await book(hoses, 1, 'Fee of the copy');
    await setRow(fee, `transfer_fee_of_id = '${copy}'`);

    await as(request(server()).post('/transactions/duplicates/merge'))
      .send({ transactionIds: [keep, copy] })
      .expect(200);
    const [flags] = await dataSource.query(
      'SELECT is_duplicate, is_verified, duplicate_match_type FROM transactions WHERE id = $1',
      [copy],
    );
    const rows = await budgetOf();

    expect(flags).toEqual({ is_duplicate: true, is_verified: false, duplicate_match_type: 'manual' });
    expect({ keep: rows.get(keep), copy: rows.get(copy), fee: rows.get(fee) }).toEqual({
      keep: { state: 'counted', budgets: [{ id: budgetId, name: 'Hoses monthly' }] },
      copy: { state: 'out' },
      fee: { state: 'out' },
    });
  });

  it('says "Not in budgets" for a fee or refund whose row is on a statement in the trash', async () => {
    const tiles = await category('Tiles');
    await budget('Tiles monthly', tiles);
    const leg = await book(tiles, 200, 'Sent leg, file in the trash');
    const fee = await book(tiles, 2, 'Fee of the trashed leg');
    await setRow(fee, `transfer_fee_of_id = '${leg}'`);
    const expense = await book(tiles, 60, 'ACME Tiles - Grout, file in the trash');
    const refund = await book(tiles, 15, 'ACME Tiles - Grout paid back');
    await setRow(refund, `transaction_type = 'income', debit = 0, credit = 15, reimbursement_of_id = '${expense}'`);
    // Not confirmed: the trash sets a statement's rows aside as copies, and a
    // confirmed one would read out as a settled copy whatever the trash check did.
    await setRow(leg, 'is_verified = false');
    await setRow(expense, 'is_verified = false');
    await trashStatementOf(leg);
    await trashStatementOf(expense);

    const rows = await budgetOf();

    expect({
      leg: rows.has(leg),
      expense: rows.has(expense),
      fee: rows.get(fee),
      refund: rows.get(refund),
    }).toEqual({ leg: false, expense: false, fee: { state: 'out' }, refund: { state: 'out' } });
  });

  it('names every budget whose figure counts a subcategory row, nearest first', async () => {
    const food = await category('Groceries and more');
    const bakery = await category('Patisserie', food);
    const foodBudget = await budget('Food monthly', food);
    const bakeryBudget = await budget('Bakery monthly', bakery);
    const bread = await book(bakery, 33, 'ACME Bakery - Rye loaf');

    expect((await budgetOf()).get(bread)).toEqual({
      state: 'counted',
      budgets: [
        { id: bakeryBudget, name: 'Bakery monthly' },
        { id: foodBudget, name: 'Food monthly' },
      ],
    });
    expect(await spent(bakeryBudget)).toBe(33);
    expect(await spent(foodBudget)).toBe(33);
  });

  it('names no budget to a key that may read transactions but not budgets', async () => {
    const secret = await category('Relocation');
    await budget('Secret plan for the move', secret);
    await book(secret, 12, 'ACME Movers - Box');
    // Creating API keys is an admin's; the key's scope still narrows what it reads.
    await dataSource.query("UPDATE users SET role = 'admin' WHERE email = $1", [email]);
    const key = (
      await as(request(server()).post('/api-keys'))
        .send({ name: 'Transactions only', scopes: ['transaction.view'] })
        .expect(201)
    ).body.key;

    await request(server()).get('/budgets').set('x-api-key', key).expect(403);
    const list = await request(server())
      .get('/transactions')
      .set('x-api-key', key)
      .query({ limit: 200 })
      .expect(200);

    expect(list.body.data.length).toBeGreaterThan(0);
    expect(list.body.data.every((row: { budget: RowBudget }) => row.budget === null)).toBe(true);
  });

  it("names the parent's budget for a subcategory row, as the parent's figure counts it", async () => {
    const food = await category('Food');
    const bakery = await category('Bakery', food);
    const budgetId = await budget('Food monthly', food);
    const bread = await book(bakery, 33, 'ACME Bakery - Bread');

    expect((await budgetOf()).get(bread)).toEqual({
      state: 'counted',
      budgets: [{ id: budgetId, name: 'Food monthly' }],
    });
    expect(await spent(budgetId)).toBe(33);
  });

  it("names no budget for a row outside the budget's window, or in a category without one", async () => {
    const moving = await category('Moving');
    const lastMonth = new Date();
    lastMonth.setDate(1);
    lastMonth.setMonth(lastMonth.getMonth() - 1);
    const at = (date: number) => day(new Date(lastMonth.getFullYear(), lastMonth.getMonth(), date));
    const budgetId = await budget('Moving costs', moving, { startsOn: at(10), endsOn: at(20) });
    const boxes = await book(moving, 40, 'ACME Movers - Boxes', at(15));
    const truck = await book(moving, 900, 'ACME Movers - Truck', today());
    const books = await book(await category('Books'), 15, 'ACME Books - Novel');

    const rows = await budgetOf();

    expect(rows.get(boxes)).toEqual({ state: 'counted', budgets: [{ id: budgetId, name: 'Moving costs' }] });
    expect(rows.get(truck)).toBeNull();
    expect(rows.get(books)).toBeNull();
    expect(await spent(budgetId)).toBe(0);
  });
});
