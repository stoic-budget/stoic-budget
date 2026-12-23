import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { Transaction } from '../../src/entities/transaction.entity';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * Before one leg of a transfer is deleted, the drawer asks what the delete
 * does to the other leg (#1724): a leg linked by hand stays and counts as
 * income or spending from then on; the leg "transfer to account" booked goes
 * with it. The answer is what the delete then does.
 */
describe('Transaction delete preview (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = {
    owner: `delete-preview-${stamp}@example.com`,
    other: `delete-preview-other-${stamp}@example.com`,
  };
  let owner: E2eAccount;
  let other: E2eAccount;
  let spendingCategoryId: string;
  let incomeCategoryId: string;
  const CHECKING = 'Checking Example';
  const SAVINGS = 'Savings Example';
  const CASH = 'Cash Example';
  const DAY = '2026-04-01';

  const as = (account: E2eAccount, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', account.workspaceId);
  const server = () => app.getHttpServer();

  async function wallet(name: string): Promise<string> {
    const res = await as(
      owner,
      request(server()).post('/wallets').send({ name, currency: 'USD' }),
    ).expect(201);
    return res.body.id as string;
  }

  async function book(
    walletId: string,
    merchant: string,
    amount: number,
    direction: 'in' | 'out',
    categoryId = direction === 'in' ? incomeCategoryId : spendingCategoryId,
  ): Promise<string> {
    const statement = await as(owner, request(server()).post('/statements/manual-expense'))
      .field('amount', String(amount))
      .field('currency', 'USD')
      .field('merchant', merchant)
      .field('categoryId', categoryId)
      .field('date', DAY)
      .field('walletId', walletId)
      .field('direction', direction)
      .field('allowDuplicates', 'true')
      .expect(201);
    const listed = await as(
      owner,
      request(server()).get(`/transactions?statementId=${statement.body.id}`),
    ).expect(200);
    return listed.body.data[0].id as string;
  }

  async function link(id: string, otherId: string) {
    await as(owner, request(server()).post(`/transactions/${id}/link-transfer`))
      .send({ otherId })
      .expect(200);
  }

  const preview = (id: string, account = owner) =>
    as(account, request(server()).get(`/transactions/${id}/delete-preview`));

  const remove = (id: string) =>
    as(owner, request(server()).delete(`/transactions/${id}`)).expect(204);

  const reload = (id: string) => dataSource.getRepository(Transaction).findOneBy({ id });

  let checkingId: string;
  let savingsId: string;
  let cashId: string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, emails.owner, 'Member One');
    other = await registerAccount(app, emails.other, 'Member Two');
    const spending = await as(owner, request(server()).get('/categories?type=expense')).expect(200);
    spendingCategoryId = spending.body[0].id;
    const income = await as(owner, request(server()).get('/categories?type=income')).expect(200);
    incomeCategoryId = income.body[0].id;
    checkingId = await wallet(CHECKING);
    savingsId = await wallet(SAVINGS);
    cashId = await wallet(CASH);
  });

  afterAll(async () => {
    if (dataSource) {
      for (const email of Object.values(emails)) await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('names the out leg that stays and counts as spending, and the delete leaves it so', async () => {
    const outId = await book(checkingId, 'Move to savings', 500, 'out');
    const inId = await book(savingsId, 'From checking', 500, 'in');
    await link(outId, inId);

    const { body } = await preview(inId).expect(200);

    expect(body.deletedWith).toEqual([]);
    expect(body.released).toHaveLength(1);
    expect(body.released[0]).toMatchObject({
      id: outId,
      currency: 'USD',
      side: 'out',
      account: CHECKING,
      countsAs: 'spending',
    });
    expect(Number(body.released[0].amount)).toBe(500);
    // No merchant: the sentence needs the money and the account, nothing else.
    expect(body.released[0]).not.toHaveProperty('counterpartyName');

    await remove(inId);
    expect(await reload(outId)).toMatchObject({ transferPairId: null });
  });

  it('names the in leg that stays and counts as income', async () => {
    const outId = await book(checkingId, 'Card top-up', 200, 'out');
    const inId = await book(savingsId, 'Card top-up', 200, 'in');
    await link(outId, inId);

    const { body } = await preview(outId).expect(200);

    expect(body.released).toEqual([
      expect.objectContaining({ id: inId, side: 'in', account: SAVINGS, countsAs: 'income' }),
    ]);
  });

  it('says an in leg on a spending category comes back as a refund', async () => {
    const outId = await book(checkingId, 'Move out', 80, 'out');
    const inId = await book(savingsId, 'Move in', 80, 'in', spendingCategoryId);
    await link(outId, inId);

    const { body } = await preview(outId).expect(200);

    expect(body.released).toEqual([expect.objectContaining({ id: inId, countsAs: 'refund' })]);
  });

  it('says a leg still waiting in Review counts nowhere yet', async () => {
    const outId = await book(checkingId, 'Move to savings', 60, 'out');
    const inId = await book(savingsId, 'From checking', 60, 'in');
    await link(outId, inId);
    await dataSource.getRepository(Transaction).update(outId, { isVerified: false });

    const { body } = await preview(inId).expect(200);

    expect(body.released).toEqual([expect.objectContaining({ id: outId, countsAs: null })]);
  });

  it('names the mirror leg "transfer to account" booked as deleted with the row', async () => {
    const withdrawalId = await book(checkingId, 'ATM withdrawal', 120, 'out');
    const moved = await as(
      owner,
      request(server()).post(`/transactions/${withdrawalId}/transfer-to-account`),
    )
      .send({ walletId: cashId })
      .expect(200);
    const mirrorId = moved.body.createdId as string;

    const original = (await preview(withdrawalId).expect(200)).body;
    expect(original.released).toEqual([]);
    expect(original.deletedWith).toEqual([
      expect.objectContaining({ id: mirrorId, side: 'in', account: CASH }),
    ]);

    // The mirror deleted on its own releases the row it mirrored.
    const mirror = (await preview(mirrorId).expect(200)).body;
    expect(mirror.deletedWith).toEqual([]);
    expect(mirror.released).toEqual([
      expect.objectContaining({ id: withdrawalId, side: 'out', countsAs: 'spending' }),
    ]);

    await remove(withdrawalId);
    expect(await reload(mirrorId)).toBeNull();
  });

  it('answers nothing for a row with no pair', async () => {
    const id = await book(checkingId, 'ACME Store - Wireless Buds', 40, 'out');

    expect((await preview(id).expect(200)).body).toEqual({ released: [], deletedWith: [] });
  });

  it("refuses another workspace's row as not found", async () => {
    const id = await book(checkingId, 'ACME Store - Desk Lamp', 25, 'out');

    await preview(id, other).expect(404);
  });
});
