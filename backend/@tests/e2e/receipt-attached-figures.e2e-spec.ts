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
 * A receipt attached to a bank row (#1804): the row holds the date, amount,
 * currency and type. The receipt page reads that row and shows those fields
 * locked; an edit that would change one is refused, so the receipt can no
 * longer say $18 while the row it documents counts $15. A category still
 * moves to the row, and a receipt that booked its own row still edits it.
 */
describe('Receipt attached to a bank row keeps its figures (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `receipt-attached-${Date.now()}@example.com`;
  let owner: E2eAccount;
  let categoryIds: string[];

  const VENDOR = 'Example Florist';
  const BANK_PAYEE = 'EXAMPLE FLORIST';
  const CHARGE = 15;
  const DAY = '2026-09-14';

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();
  const transactions = () => dataSource.getRepository(Transaction);

  let rows = 0;

  /** A bank row: an imported card charge, on a statement of its own (each its own terminal). */
  async function bankRow(): Promise<{ rowId: string; payee: string }> {
    rows += 1;
    const payee = `${BANK_PAYEE}-${rows}`;
    const statement = await as(request(server()).post('/statements/manual-expense'))
      .field('amount', String(CHARGE))
      .field('currency', 'EUR')
      .field('merchant', payee)
      .field('categoryId', categoryIds[0])
      .field('date', DAY)
      .expect(201);
    const listed = await as(
      request(server()).get(`/transactions?statementId=${statement.body.id}`),
    ).expect(200);
    return { rowId: listed.body.data[0].id, payee };
  }

  /** Raw insert, so a receipt with no currency stays without one. */
  async function insertReceipt(parsed: Record<string, unknown>): Promise<string> {
    const [row] = await dataSource.query(
      `INSERT INTO receipts
         (user_id, workspace_id, source, subject, sender, received_at, parsed_data, status)
       VALUES ($1, $2, 'scan', 'florist.jpg', 'scan', now(), $3::jsonb, 'draft')
       RETURNING id`,
      [owner.userId, owner.workspaceId, JSON.stringify(parsed)],
    );
    return row.id;
  }

  /** What the receipt page sends on every save: every field, as the form holds it. */
  const formPayload = (overrides: Record<string, unknown> = {}) => ({
    parsedData: {
      vendor: VENDOR,
      amount: CHARGE,
      currency: 'EUR',
      date: DAY,
      paymentMethod: '',
      transactionType: 'expense',
      lineItems: [],
      ...overrides,
    },
  });

  async function attachedReceipt(parsed: Record<string, unknown>) {
    const { rowId, payee } = await bankRow();
    const receiptId = await insertReceipt(parsed);
    await as(request(server()).post(`/receipts/${receiptId}/approve`))
      .send({ transactionId: rowId })
      .expect(201);
    return { rowId, receiptId, payee };
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    owner = await registerAccount(app, email, 'Member One');
    await as(request(server()).patch(`/workspaces/${owner.workspaceId}`))
      .send({ currency: 'EUR' })
      .expect(200);
    const categories = await as(request(server()).get('/categories?type=expense')).expect(200);
    categoryIds = categories.body.map((category: { id: string }) => category.id);
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it("names the bank row's figures on the receipt it is attached to", async () => {
    const { rowId, receiptId, payee } = await attachedReceipt({
      vendor: VENDOR,
      amount: CHARGE,
      currency: 'EUR',
      date: DAY,
    });

    const read = await as(request(server()).get(`/receipts/${receiptId}`)).expect(200);
    expect(read.body.attachedRow).toEqual({
      id: rowId,
      statementId: expect.any(String),
      transactionDate: DAY,
      amount: CHARGE,
      currency: 'EUR',
      transactionType: 'expense',
      counterpartyName: payee,
      categoryId: categoryIds[0],
    });
  });

  it('refuses an amount, date, currency or type that would part from the bank row', async () => {
    const { rowId, receiptId } = await attachedReceipt({
      vendor: VENDOR,
      amount: CHARGE,
      currency: 'EUR',
      date: DAY,
    });

    for (const change of [
      { amount: CHARGE + 3 },
      { date: '2026-09-20' },
      { currency: 'USD' },
      { transactionType: 'income' },
    ]) {
      const refused = await as(request(server()).patch(`/receipts/${receiptId}`))
        .send(formPayload(change))
        .expect(409);
      expect(refused.body.error.code).toBe('RECEIPT_ATTACHED_FIGURES_LOCKED');
    }

    const [stored] = await dataSource.query('SELECT parsed_data FROM receipts WHERE id = $1', [
      receiptId,
    ]);
    expect(stored.parsed_data).toMatchObject({ amount: CHARGE, date: DAY, currency: 'EUR' });
    const row = await transactions().findOneByOrFail({ id: rowId });
    expect(Number(row.amount)).toBe(CHARGE);
    expect(String(row.transactionDate).slice(0, 10)).toBe(DAY);
  });

  it('takes the whole form unchanged with a new category, and moves that category to the row', async () => {
    const { rowId, receiptId } = await attachedReceipt({
      vendor: VENDOR,
      amount: CHARGE,
      currency: 'EUR',
      // As stored by a parse: a full timestamp, where the form sends the day.
      date: `${DAY}T00:00:00.000Z`,
    });

    await as(request(server()).patch(`/receipts/${receiptId}`))
      .send(formPayload({ categoryId: categoryIds[1], vendor: 'Example Florist Ltd' }))
      .expect(200);

    const row = await transactions().findOneByOrFail({ id: rowId });
    expect(row.categoryId).toBe(categoryIds[1]);
    expect(Number(row.amount)).toBe(CHARGE);
  });

  it("takes a save on a receipt stored without a currency: the form sends the workspace's", async () => {
    const { receiptId } = await attachedReceipt({ vendor: VENDOR, amount: CHARGE, date: DAY });

    await as(request(server()).patch(`/receipts/${receiptId}`))
      .send(formPayload({ categoryId: categoryIds[1] }))
      .expect(200);
  });

  it('brings a receipt that had parted from its row back to the row on its next save', async () => {
    // Saved as 18 before the fix, while the row counts 15: the form shows the row's 15.
    const { rowId, receiptId } = await attachedReceipt({
      vendor: VENDOR,
      amount: CHARGE + 3,
      currency: 'EUR',
      date: DAY,
    });

    await as(request(server()).patch(`/receipts/${receiptId}`))
      .send(formPayload({ amount: CHARGE + 2 }))
      .expect(409);
    await as(request(server()).patch(`/receipts/${receiptId}`))
      .send(formPayload({ categoryId: categoryIds[1] }))
      .expect(200);

    const [stored] = await dataSource.query('SELECT parsed_data FROM receipts WHERE id = $1', [
      receiptId,
    ]);
    expect(stored.parsed_data.amount).toBe(CHARGE);
    expect(Number((await transactions().findOneByOrFail({ id: rowId })).amount)).toBe(CHARGE);
  });

  it('keeps a row the receipt booked its own after an account is picked for it', async () => {
    const receiptId = await insertReceipt({
      vendor: VENDOR,
      amount: CHARGE,
      currency: 'EUR',
      date: DAY,
      transactionType: 'expense',
    });
    const approved = await as(request(server()).post(`/receipts/${receiptId}/approve`))
      .send({ transactionId: null })
      .expect(201);
    const rowId = approved.body.transaction.id;
    const wallet = await as(request(server()).post('/wallets'))
      .send({ name: 'Member One cash', currency: 'EUR', initialBalance: 0 })
      .expect(201);
    await as(request(server()).put(`/transactions/${rowId}`))
      .send({ walletId: wallet.body.id })
      .expect(200);

    const read = await as(request(server()).get(`/receipts/${receiptId}`)).expect(200);
    expect(read.body.attachedRow).toBeNull();
    await as(request(server()).patch(`/receipts/${receiptId}`))
      .send(formPayload({ amount: CHARGE + 3 }))
      .expect(200);
    expect(Number((await transactions().findOneByOrFail({ id: rowId })).amount)).toBe(CHARGE + 3);
  });

  it('still edits the row a receipt booked itself', async () => {
    const receiptId = await insertReceipt({
      vendor: VENDOR,
      amount: CHARGE,
      currency: 'EUR',
      date: DAY,
      transactionType: 'expense',
    });
    const approved = await as(request(server()).post(`/receipts/${receiptId}/approve`))
      .send({ transactionId: null })
      .expect(201);

    const read = await as(request(server()).get(`/receipts/${receiptId}`)).expect(200);
    expect(read.body.attachedRow).toBeNull();

    await as(request(server()).patch(`/receipts/${receiptId}`))
      .send(formPayload({ amount: CHARGE + 3 }))
      .expect(200);
    const row = await transactions().findOneByOrFail({ id: approved.body.transaction.id });
    expect(Number(row.amount)).toBe(CHARGE + 3);
  });
});
