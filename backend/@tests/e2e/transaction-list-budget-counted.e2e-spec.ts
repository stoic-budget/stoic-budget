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
    const adjustment = await book(groceries, 40, 'Balance correction');
    await setRow(adjustment, "transfer_pair_id = gen_random_uuid(), transfer_pair_kind = 'adjustment'");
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
      adjustment: rows.get(adjustment),
      leftOut: rows.get(leftOut),
      refund: rows.get(refund),
      waiting: rows.get(waiting),
      waitingTransfer: rows.get(waitingTransfer),
      waitingLeftOut: rows.get(waitingLeftOut),
    }).toEqual({
      expense: named,
      transfer: { state: 'out' },
      adjustment: { state: 'out' },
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

    const payment = await book(travel, 100, 'Loan payment');
    const interest = await book(travel, 7, 'Loan interest');
    await setRow(interest, `loan_interest_of_id = '${payment}'`);
    await setRow(payment, 'is_verified = false');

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

    const waitingIds = { fee, interest, repaid, onReading };
    const before = await budgetOf();
    expect(Object.fromEntries(Object.entries(waitingIds).map(([key, id]) => [key, before.get(id)]))).toEqual({
      fee: { state: 'later' },
      interest: { state: 'later' },
      repaid: { state: 'later' },
      onReading: { state: 'later' },
    });

    await setRow(leg, 'is_pending = false');
    await setRow(payment, 'is_verified = true');
    await setRow(expense, 'is_verified = true');
    await dataSource.query('UPDATE statements SET status = $2 WHERE id = $1', [statementId, status]);
    const after = await budgetOf();
    for (const id of Object.values(waitingIds)) {
      expect(after.get(id)).toEqual({ state: 'counted', budgets: [{ id: budgetId, name: 'Travel monthly' }] });
    }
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
