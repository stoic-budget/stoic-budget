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
 * Money moved to an own account the app does not track is neither spending nor
 * income, and is named in the totals instead of vanishing. It rides on the
 * "left out of budgets" mark every figure already reads.
 */
describe('Moved to an own account (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `ownmove-${Date.now()}@example.com`;
  let account: E2eAccount;
  let categoryId: string;
  let booked = 0;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', account.workspaceId);
  const server = () => app.getHttpServer();

  async function book(merchant: string, amount: number): Promise<string> {
    booked += 1;
    const statement = await as(request(server()).post('/statements/manual-expense'))
      .field('amount', String(amount))
      .field('currency', 'EUR')
      .field('merchant', `${merchant} ${booked}`)
      .field('categoryId', categoryId)
      .field('date', '2026-12-14')
      .expect(201);
    const listed = await as(
      request(server()).get(`/transactions?statementId=${statement.body.id}`),
    ).expect(200);
    return listed.body.data[0].id;
  }

  const totals = async () =>
    (await as(request(server()).get('/transactions/totals')).expect(200)).body;
  const edit = (id: string, body: Record<string, unknown>) =>
    as(request(server()).put(`/transactions/${id}`)).send(body);

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    account = await registerAccount(app, email, 'Own Move');
    await dataSource.query("UPDATE workspaces SET currency = 'EUR' WHERE id = $1", [
      account.workspaceId,
    ]);
    const categories = await as(request(server()).get('/categories?type=expense')).expect(200);
    categoryId = categories.body[0].id;
  });

  afterAll(async () => {
    if (dataSource) await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  it('takes the money out of spending and names it, then puts it back', async () => {
    await book('Example Grocer', 40);
    const pot = await book('Transfer to Savings', 150);
    expect((await totals()).currencies[0].spending).toBe(190);

    const moved = await edit(pot, {
      movedToOwnAccount: true,
      ownAccountName: '  Savings at Example Bank ',
    }).expect(200);
    expect(moved.body).toMatchObject({
      movedToOwnAccount: true,
      ownAccountName: 'Savings at Example Bank',
      excludedFromBudgets: true,
    });
    const after = await totals();
    expect(after.currencies[0].spending).toBe(40);
    expect(after.movedToOwn).toEqual([{ currency: 'EUR', amount: 150 }]);

    const undone = await edit(pot, { movedToOwnAccount: false }).expect(200);
    expect(undone.body).toMatchObject({
      movedToOwnAccount: false,
      ownAccountName: null,
      excludedFromBudgets: false,
    });
    const back = await totals();
    expect(back.currencies[0].spending).toBe(190);
    expect(back.movedToOwn).toEqual([]);
  });

  it('is undone by counting the row in budgets by hand, so it is never both', async () => {
    const id = await book('Transfer to Pot', 25);
    await edit(id, { movedToOwnAccount: true }).expect(200);
    const counted = await edit(id, { excludedFromBudgets: false }).expect(200);
    expect(counted.body).toMatchObject({ movedToOwnAccount: false, ownAccountName: null });
    expect((await totals()).movedToOwn).toEqual([]);
  });

  it('refuses money that came in', async () => {
    const id = await book('Example Payer - Refund', 12);
    await dataSource.query(
      `UPDATE transactions SET transaction_type = 'income', credit = amount, debit = 0 WHERE id = $1`,
      [id],
    );
    await edit(id, { movedToOwnAccount: true }).expect(400);
  });

  it('leaves a row left out by hand alone when "undo move" is sent for it', async () => {
    const id = await book('One-off Purchase', 30);
    await edit(id, { excludedFromBudgets: true }).expect(200);

    const sent = await edit(id, { movedToOwnAccount: false }).expect(200);

    expect(sent.body).toMatchObject({ excludedFromBudgets: true, movedToOwnAccount: false });
  });

  it('stops being a move when the row turns into money that came in', async () => {
    const id = await book('Transfer to Reserve', 15);
    await edit(id, { movedToOwnAccount: true, ownAccountName: 'Reserve' }).expect(200);

    const flipped = await edit(id, { credit: 15, debit: 0 }).expect(200);

    expect(flipped.body).toMatchObject({
      transactionType: 'income',
      movedToOwnAccount: false,
      ownAccountName: null,
    });
    expect((await totals()).movedToOwn).toEqual([]);
  });

  it('keeps a name only on a row that is moved', async () => {
    const id = await book('Plain Purchase', 9);
    const named = await edit(id, { ownAccountName: '  Sneaky ' }).expect(200);
    expect(named.body.ownAccountName).toBeNull();

    await edit(id, { movedToOwnAccount: true, ownAccountName: 'Pot' }).expect(200);
    const renamed = await edit(id, { ownAccountName: ' Renamed ' }).expect(200);
    expect(renamed.body).toMatchObject({ movedToOwnAccount: true, ownAccountName: 'Renamed' });
  });
});
