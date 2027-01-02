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
 * A receipt attached to a row it did not book (#1804): the row holds the
 * figures that count, and the receipt keeps its own date, amount, currency and
 * type as read from the paper, locked. The receipt page names the row's
 * figures beside them. An edit that would change the receipt's figures is
 * refused, and no save ever writes the row's figures into the receipt: one
 * order paid as two charges, a split row, a foreign-currency row all keep
 * what the paper says. A category is the row's, where a pick is copied.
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
  async function bankRow(
    amount = CHARGE,
    date = DAY,
    payee = `${BANK_PAYEE}-${++rows}`,
  ): Promise<{ rowId: string; payee: string }> {
    const statement = await as(request(server()).post('/statements/manual-expense'))
      .field('amount', String(amount))
      .field('currency', 'EUR')
      .field('merchant', payee)
      .field('categoryId', categoryIds[0])
      .field('date', date)
      .expect(201);
    const listed = await as(
      request(server()).get(`/transactions?statementId=${statement.body.id}`),
    ).expect(200);
    return { rowId: listed.body.data[0].id, payee };
  }

  /** Raw insert, so a receipt with no currency stays without one. */
  async function insertReceipt(parsed: Record<string, unknown>, source = 'scan'): Promise<string> {
    const [row] = await dataSource.query(
      `INSERT INTO receipts
         (user_id, workspace_id, source, subject, sender, received_at, parsed_data, status)
       VALUES ($1, $2, $4, 'florist.jpg', 'scan', now(), $3::jsonb, 'draft')
       RETURNING id`,
      [owner.userId, owner.workspaceId, JSON.stringify(parsed), source],
    );
    return row.id;
  }

  const attach = (receiptId: string, rowId: string) =>
    as(request(server()).post(`/receipts/${receiptId}/approve`))
      .send({ transactionId: rowId })
      .expect(201);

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

  /** The page's form with the row's figures in it, as the first version of this fix sent. */
  const rowFigures = (row: Record<string, unknown>, overrides: Record<string, unknown> = {}) =>
    formPayload({
      amount: row.amount,
      currency: row.currency,
      date: row.transactionDate,
      transactionType: row.transactionType,
      ...overrides,
    });

  const stored = async (receiptId: string) =>
    (await dataSource.query('SELECT parsed_data FROM receipts WHERE id = $1', [receiptId]))[0]
      .parsed_data;
  const read = async (receiptId: string) =>
    (await as(request(server()).get(`/receipts/${receiptId}`)).expect(200)).body;

  /** What the documents list sends for a picked category: the id and the name, nothing else. */
  const fromList = (receiptId: string, picked: number) =>
    as(request(server()).patch(`/receipts/${receiptId}`)).send({
      parsedData: { categoryId: categoryIds[picked], category: `Picked ${picked}` },
    });
  /** The receipt as the documents list reads it. */
  const listed = async (receiptId: string) => {
    const page = await as(request(server()).get('/receipts/documents')).expect(200);
    return page.body.receipts.find((receipt: { id: string }) => receipt.id === receiptId);
  };

  async function attachedReceipt(parsed: Record<string, unknown>) {
    const { rowId, payee } = await bankRow();
    const receiptId = await insertReceipt(parsed);
    await attach(receiptId, rowId);
    return { rowId, receiptId, payee };
  }

  const ownFigures = { vendor: VENDOR, amount: CHARGE, currency: 'EUR', date: DAY };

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
    const { rowId, receiptId, payee } = await attachedReceipt(ownFigures);

    expect((await read(receiptId)).attachedRow).toEqual({
      id: rowId,
      statementId: expect.any(String),
      transactionDate: DAY,
      amount: CHARGE,
      currency: 'EUR',
      amountForeign: null,
      amountForeignCurrency: null,
      transactionType: 'expense',
      counterpartyName: payee,
      categoryId: categoryIds[0],
      splitTotal: null,
      splitCategoryIds: null,
      taxLocked: false,
      paidInCharges: null,
    });
  });

  it('refuses a change to its own amount, date, currency or type, and stores nothing', async () => {
    const { rowId, receiptId } = await attachedReceipt(ownFigures);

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

    expect(await stored(receiptId)).toMatchObject({ amount: CHARGE, date: DAY, currency: 'EUR' });
    const row = await transactions().findOneByOrFail({ id: rowId });
    expect(Number(row.amount)).toBe(CHARGE);
    expect(String(row.transactionDate).slice(0, 10)).toBe(DAY);
  });

  it('takes its own figures as they are written differently, and stores them unchanged', async () => {
    const { receiptId } = await attachedReceipt({
      ...ownFigures,
      // As stored by a parse: a full timestamp, where the form sends the day.
      date: `${DAY}T00:00:00.000Z`,
    });

    await as(request(server()).patch(`/receipts/${receiptId}`))
      .send(formPayload({ amount: CHARGE + 0.004, currency: 'eur', vendor: 'Example Florist Ltd' }))
      .expect(200);

    expect(await stored(receiptId)).toMatchObject({
      vendor: 'Example Florist Ltd',
      amount: CHARGE,
      currency: 'EUR',
      date: `${DAY}T00:00:00.000Z`,
    });
  });

  it("takes a save on a receipt stored without a currency: the form sends the workspace's", async () => {
    const { receiptId } = await attachedReceipt({ vendor: VENDOR, amount: CHARGE, date: DAY });
    // Stored before receipts took the workspace's currency on save (#685): none at all.
    await dataSource.query(
      "UPDATE receipts SET parsed_data = parsed_data - 'currency' WHERE id = $1",
      [receiptId],
    );

    await as(request(server()).patch(`/receipts/${receiptId}`))
      .send(formPayload({ categoryId: categoryIds[1] }))
      .expect(200);
    // Saving fills in the workspace's currency (#685): the one the form showed and sent.
    expect((await stored(receiptId)).currency).toBe('EUR');
    await as(request(server()).patch(`/receipts/${receiptId}`))
      .send(formPayload({ currency: 'USD' }))
      .expect(409);
  });

  it('keeps an amount that differs from its row, and never takes the row’s', async () => {
    // Saved as 18 while the row counts 15: the page says both, the receipt stays 18.
    const { receiptId } = await attachedReceipt({ ...ownFigures, amount: CHARGE + 3 });
    const row = (await read(receiptId)).attachedRow;

    await as(request(server()).patch(`/receipts/${receiptId}`))
      .send(rowFigures(row))
      .expect(409);
    await as(request(server()).patch(`/receipts/${receiptId}`))
      .send(formPayload({ amount: CHARGE + 3, categoryId: categoryIds[1] }))
      .expect(200);
    expect((await stored(receiptId)).amount).toBe(CHARGE + 3);
  });

  it('one order paid as two charges: attached to one, the receipt keeps its total (P9)', async () => {
    for (const [amount, date] of [
      [60, '2026-07-10'],
      [40, '2026-07-12'],
    ] as const) {
      await bankRow(amount, date, 'ACME MARKETPLACE');
    }
    const receiptId = await insertReceipt(
      {
        vendor: 'ACME Marketplace',
        amount: 100,
        currency: 'EUR',
        date: '2026-07-10',
        transactionType: 'expense',
      },
      'imap',
    );
    const matches = await as(
      request(server()).get(`/receipts/${receiptId}/transaction-matches`),
    ).expect(200);
    expect(matches.body.suggestion.kind).toBe('multi');
    const charge = matches.body.data.find((row: { amount: number }) => Number(row.amount) === 60);
    await attach(receiptId, charge.id);

    const row = (await read(receiptId)).attachedRow;
    expect([row.amount, row.paidInCharges]).toEqual([60, 2]);
    await as(request(server()).patch(`/receipts/${receiptId}`))
      .send(rowFigures(row, { vendor: 'ACME Marketplace', categoryId: categoryIds[1] }))
      .expect(409);
    expect((await stored(receiptId)).amount).toBe(100);

    // Corrected since to the one charge it now documents: no longer "paid in 2 charges".
    await dataSource.query(
      `UPDATE receipts SET parsed_data = jsonb_set(parsed_data, '{amount}', '60') WHERE id = $1`,
      [receiptId],
    );
    expect((await read(receiptId)).attachedRow.paidInCharges).toBeNull();
    await dataSource.query(
      `UPDATE receipts SET parsed_data = jsonb_set(parsed_data, '{amount}', '75') WHERE id = $1`,
      [receiptId],
    );
    expect((await read(receiptId)).attachedRow.paidInCharges).toBeNull();
  });

  it('keeps the category of a row on a filed tax return, and says it is filed', async () => {
    const { rowId, receiptId } = await attachedReceipt({
      ...ownFigures,
      categoryId: categoryIds[0],
    });
    // Filed on a tax return: assessed, then locked.
    await dataSource.query(
      'UPDATE transactions SET tax_amount = 0, tax_locked = true WHERE id = $1',
      [rowId],
    );
    expect((await read(receiptId)).attachedRow.taxLocked).toBe(true);

    await as(request(server()).patch(`/receipts/${receiptId}`))
      .send(formPayload({ categoryId: categoryIds[1], vendor: 'Example Florist Ltd' }))
      .expect(200);
    expect((await transactions().findOneByOrFail({ id: rowId })).categoryId).toBe(categoryIds[0]);
    expect(await stored(receiptId)).toMatchObject({
      categoryId: categoryIds[0],
      vendor: 'Example Florist Ltd',
    });
  });

  it('two receipts on two parts of a split: each names its own part, never the whole (P1, P2)', async () => {
    const { rowId } = await bankRow(30.3);
    await as(request(server()).post(`/transactions/${rowId}/split`))
      .send({
        parts: [
          { amount: 10.1, categoryId: categoryIds[0] },
          { amount: 20.2, categoryId: categoryIds[1] },
        ],
      })
      .expect(200);
    const parts = await transactions().find({
      where: { splitGroupId: (await transactions().findOneByOrFail({ id: rowId })).splitGroupId! },
      order: { splitIndex: 'ASC' },
    });
    const first = await insertReceipt({ ...ownFigures, amount: 10.1 });
    const second = await insertReceipt({ ...ownFigures, amount: 20.2 });
    // An approve refuses a split part (#1795): receipts attached to parts before that stay.
    for (const [receiptId, part] of [first, second].map((id, i) => [id, parts[i]] as const)) {
      await dataSource.query(
        `UPDATE receipts SET transaction_id = $2, status = 'approved', created_transaction = false
          WHERE id = $1`,
        [receiptId, part.id],
      );
    }

    const firstRow = (await read(first)).attachedRow;
    const secondRow = (await read(second)).attachedRow;
    expect([firstRow.amount, firstRow.splitTotal]).toEqual([10.1, 30.3]);
    expect([secondRow.amount, secondRow.splitTotal]).toEqual([20.2, 30.3]);
    expect(secondRow.categoryId).toBe(categoryIds[1]);
    expect([...secondRow.splitCategoryIds].sort()).toEqual(
      [categoryIds[0], categoryIds[1]].sort(),
    );

    await as(request(server()).patch(`/receipts/${second}`))
      .send(formPayload({ amount: 30.3 }))
      .expect(409);
    await as(request(server()).patch(`/receipts/${second}`))
      .send(formPayload({ amount: 20.2, categoryId: categoryIds[2] }))
      .expect(200);
    expect([(await stored(first)).amount, (await stored(second)).amount]).toEqual([10.1, 20.2]);
  });

  it('a foreign-currency receipt keeps its currency and amount on a home-currency row (P6)', async () => {
    const { rowId } = await bankRow();
    await transactions().update(
      { id: rowId },
      { amountForeign: 18, amountForeignCurrency: 'USD' },
    );
    const receiptId = await insertReceipt({ ...ownFigures, amount: 18, currency: 'USD' });
    await attach(receiptId, rowId);

    const row = (await read(receiptId)).attachedRow;
    expect(row).toMatchObject({ amount: CHARGE, currency: 'EUR', amountForeign: 18 });
    expect(row.amountForeignCurrency).toBe('USD');
    await as(request(server()).patch(`/receipts/${receiptId}`))
      .send(rowFigures(row))
      .expect(409);
    await as(request(server()).patch(`/receipts/${receiptId}`))
      .send(formPayload({ amount: 18, currency: 'USD', vendor: 'ACME US Store' }))
      .expect(200);
    expect(await stored(receiptId)).toMatchObject({ amount: 18, currency: 'USD' });
  });

  it('names the money of a row that keeps it only in its debit (P7)', async () => {
    const { rowId } = await bankRow();
    await dataSource.query('UPDATE transactions SET amount = NULL, debit = $2 WHERE id = $1', [
      rowId,
      CHARGE,
    ]);
    const receiptId = await insertReceipt(ownFigures);
    await attach(receiptId, rowId);

    expect((await read(receiptId)).attachedRow.amount).toBe(CHARGE);
  });

  it("weighs a category pick against the row's, where it is copied (P8)", async () => {
    const { rowId, receiptId } = await attachedReceipt({
      ...ownFigures,
      categoryId: categoryIds[1],
    });
    const rowCategory = async () => (await transactions().findOneByOrFail({ id: rowId })).categoryId;
    await as(request(server()).put(`/transactions/${rowId}`))
      .send({ categoryId: categoryIds[2] })
      .expect(200);

    // Picking the receipt's own category again is a pick: the row, filed elsewhere now, takes it.
    await as(request(server()).patch(`/receipts/${receiptId}`))
      .send(formPayload({ categoryId: categoryIds[1] }))
      .expect(200);
    expect(await rowCategory()).toBe(categoryIds[1]);

    // The form shows the row's category: sending it back is no pick, and leaves the receipt's own.
    await as(request(server()).put(`/transactions/${rowId}`))
      .send({ categoryId: categoryIds[3] })
      .expect(200);
    await as(request(server()).patch(`/receipts/${receiptId}`))
      .send(formPayload({ categoryId: categoryIds[3] }))
      .expect(200);
    expect(await rowCategory()).toBe(categoryIds[3]);
    expect((await stored(receiptId)).categoryId).toBe(categoryIds[1]);
  });

  it("takes the row's own category picked in the documents list, and leaves the row as it was", async () => {
    const { rowId, receiptId } = await attachedReceipt({
      ...ownFigures,
      categoryId: categoryIds[1],
      category: 'Before',
    });
    const statementId = (await transactions().findOneByOrFail({ id: rowId })).statementId;
    // A scan keeps a document of its own, which follows the receipt's category.
    const [scan] = await dataSource.query(
      `INSERT INTO statements
         (user_id, workspace_id, file_name, file_path, file_type, file_size, file_hash, bank_name,
          status, currency, category_id)
       SELECT user_id, workspace_id, 'florist.jpg', file_path, file_type, file_size, $2, bank_name,
              status, currency, $3::uuid
         FROM statements WHERE id = $1 RETURNING id`,
      [statementId, `scan-${receiptId}`, categoryIds[1]],
    );
    await dataSource.query('UPDATE receipts SET statement_id = $2 WHERE id = $1', [
      receiptId,
      scan.id,
    ]);
    const before = await transactions().findOneByOrFail({ id: rowId });
    expect(before.categoryId).toBe(categoryIds[0]);

    await fromList(receiptId, 0).expect(200);

    expect(await listed(receiptId)).toMatchObject({
      category: { id: categoryIds[0] },
      parsedData: { category: 'Picked 0' },
    });
    // Unmarked: it is the row's category, not a new choice that could teach the payee.
    expect((await stored(receiptId)).categorySource).toBeUndefined();
    const after = await transactions().findOneByOrFail({ id: rowId });
    expect([after.categoryId, after.categorySource, after.updatedAt]).toEqual([
      before.categoryId,
      before.categorySource,
      before.updatedAt,
    ]);
    const [document] = await dataSource.query('SELECT category_id FROM statements WHERE id = $1', [
      scan.id,
    ]);
    expect(document.category_id).toBe(categoryIds[0]);
  });

  it.each([
    ['with a category of its own', 0],
    ['without a category', null],
  ] as const)(
    'refuses a category picked in the documents list for a filed row: a receipt %s',
    async (_case, own) => {
      const { rowId, receiptId } = await attachedReceipt({
        ...ownFigures,
        ...(own === null ? {} : { categoryId: categoryIds[own], category: 'Before' }),
      });
      await dataSource.query(
        'UPDATE transactions SET tax_amount = 0, tax_locked = true WHERE id = $1',
        [rowId],
      );
      const before = await stored(receiptId);

      const refused = await fromList(receiptId, 2).expect(409);

      expect(refused.body.error.code).toBe('TAX_LOCKED');
      expect(await stored(receiptId)).toEqual(before);
      expect((await transactions().findOneByOrFail({ id: rowId })).categoryId).toBe(categoryIds[0]);
      // The category the row was filed under is no change to the return.
      await fromList(receiptId, 0).expect(200);
      expect((await listed(receiptId)).category.id).toBe(categoryIds[0]);
    },
  );

  it('stores no category name when the category itself is not taken', async () => {
    const { rowId, receiptId } = await attachedReceipt(ownFigures);
    await dataSource.query(
      'UPDATE transactions SET tax_amount = 0, tax_locked = true WHERE id = $1',
      [rowId],
    );

    await as(request(server()).patch(`/receipts/${receiptId}`))
      .send(formPayload({ categoryId: categoryIds[2], category: 'Picked 2' }))
      .expect(200);
    expect((await stored(receiptId)).category).toBeUndefined();
  });

  it("a receipt without a category takes the row's quietly when the form sends it back", async () => {
    const { rowId, receiptId } = await attachedReceipt(ownFigures);

    await as(request(server()).patch(`/receipts/${receiptId}`))
      .send(formPayload({ categoryId: categoryIds[0] }))
      .expect(200);
    expect(await stored(receiptId)).toMatchObject({ categoryId: categoryIds[0] });
    expect((await stored(receiptId)).categorySource).toBeUndefined();
    expect((await transactions().findOneByOrFail({ id: rowId })).categoryId).toBe(categoryIds[0]);
  });

  it('locks a receipt attached to a row with no statement or account, and leaves the row alone (P3)', async () => {
    // A payable's cash payment or a goal purchase: a row that existed, booked by hand.
    const [row] = await dataSource.query(
      `INSERT INTO transactions
         (workspace_id, transaction_date, counterparty_name, payment_purpose, transaction_type,
          amount, debit, currency, is_verified)
       VALUES ($1, $2, 'ACME Bill Co', 'ACME Bill Co', 'expense', $3, $3, 'EUR', true)
       RETURNING id`,
      [owner.workspaceId, DAY, CHARGE],
    );
    const receiptId = await insertReceipt(ownFigures);
    await attach(receiptId, row.id);

    expect((await read(receiptId)).attachedRow).toMatchObject({ id: row.id, amount: CHARGE });
    await as(request(server()).patch(`/receipts/${receiptId}`))
      .send(formPayload({ amount: 99, date: '2026-09-20' }))
      .expect(409);
    await as(request(server()).patch(`/receipts/${receiptId}`))
      .send(formPayload({ vendor: 'ACME Bill Company' }))
      .expect(200);
    const after = await transactions().findOneByOrFail({ id: row.id });
    expect(Number(after.amount)).toBe(CHARGE);
    expect(String(after.transactionDate).slice(0, 10)).toBe(DAY);
    expect(after.counterpartyName).toBe('ACME Bill Co');
  });

  it('keeps a row the receipt booked its own after an account is picked for it', async () => {
    const receiptId = await insertReceipt({ ...ownFigures, transactionType: 'expense' });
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

    expect((await read(receiptId)).attachedRow).toBeNull();
    await as(request(server()).patch(`/receipts/${receiptId}`))
      .send(formPayload({ amount: CHARGE + 3 }))
      .expect(200);
    expect(Number((await transactions().findOneByOrFail({ id: rowId })).amount)).toBe(CHARGE + 3);
  });

  it('still edits the row a receipt booked itself', async () => {
    const receiptId = await insertReceipt({ ...ownFigures, transactionType: 'expense' });
    const approved = await as(request(server()).post(`/receipts/${receiptId}/approve`))
      .send({ transactionId: null })
      .expect(201);

    expect((await read(receiptId)).attachedRow).toBeNull();
    await as(request(server()).patch(`/receipts/${receiptId}`))
      .send(formPayload({ amount: CHARGE + 3 }))
      .expect(200);
    const row = await transactions().findOneByOrFail({ id: approved.body.transaction.id });
    expect(Number(row.amount)).toBe(CHARGE + 3);
  });
});
