import { randomUUID } from 'node:crypto';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import {
  BankName,
  FileType,
  Receipt,
  Statement,
  StatementStatus,
  Transaction,
  TransactionType,
} from '../../src/entities';
import { ReceiptsService } from '../../src/modules/receipts/receipts.service';
import { ReceiptMatchService } from '../../src/modules/receipts/services/receipt-match.service';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * A receipt the amount does not match (another currency, a tip) is attached by
 * picking its bank row (#1795): the picker offers only rows that count, the
 * approve refuses a row it never offers (and, naming no row, a stored
 * suggestion that stopped counting), and reading the picker never undoes an
 * edit or an approve made meanwhile.
 */
describe('Picking the bank row for a receipt (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let receipts: ReceiptsService;
  let matcher: ReceiptMatchService;
  const email = `receipt-pick-row-${Date.now()}@example.com`;
  let owner: E2eAccount;

  const DAY = '2026-11-22';
  const SHOP = 'ACME Store London';
  const RECEIPT_TOTAL = 30;
  const BANK_AMOUNT = 38.1;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();
  const transactions = () => dataSource.getRepository(Transaction);
  const receiptRows = () => dataSource.getRepository(Receipt);

  async function receiptOf(amount = RECEIPT_TOTAL, extra: object = {}): Promise<string> {
    const [row] = await dataSource.query(
      `INSERT INTO receipts
         (user_id, workspace_id, source, subject, sender, received_at, parsed_data, status)
       VALUES ($1, $2, 'upload', 'receipt.jpg', 'me', now(), $3::jsonb, 'draft')
       RETURNING id`,
      [
        owner.userId,
        owner.workspaceId,
        JSON.stringify({
          date: DAY,
          amount,
          currency: 'GBP',
          vendor: SHOP,
          transactionType: 'expense',
          ...extra,
        }),
      ],
    );
    return row.id;
  }

  const bankRow = (over: Partial<Transaction> = {}) =>
    transactions().save(
      transactions().create({
        workspaceId: owner.workspaceId,
        transactionDate: new Date(DAY),
        counterpartyName: SHOP,
        paymentPurpose: 'Card',
        currency: 'USD',
        transactionType: TransactionType.EXPENSE,
        amount: BANK_AMOUNT,
        debit: BANK_AMOUNT,
        credit: null,
        isVerified: false,
        isDuplicate: false,
        ...over,
      }),
    );

  const statement = (status: StatementStatus) =>
    dataSource.getRepository(Statement).save(
      dataSource.getRepository(Statement).create({
        userId: owner.userId,
        workspaceId: owner.workspaceId,
        fileName: `${status}.pdf`,
        filePath: `/tmp/${randomUUID()}.pdf`,
        fileType: FileType.PDF,
        fileSize: 1,
        fileHash: randomUUID(),
        bankName: BankName.OTHER,
        status,
        accountNumber: 'GB00 0000 0001',
        currency: 'USD',
      }),
    );

  /** `refresh` held between its read and its write, the way a slow GET is while an edit lands. */
  async function refreshPausedWhile(id: string, during: () => Promise<unknown>) {
    let release!: () => void;
    const gate = new Promise<void>(resolve => {
      release = resolve;
    });
    let entered!: () => void;
    const inSuggest = new Promise<void>(resolve => {
      entered = resolve;
    });
    const original = matcher.suggest.bind(matcher);
    const spy = vi.spyOn(matcher, 'suggest').mockImplementation(async receipt => {
      entered();
      await gate;
      return original(receipt);
    });
    try {
      const refreshing = matcher.refresh(id, owner.workspaceId);
      await inSuggest;
      await during();
      release();
      await refreshing;
    } finally {
      spy.mockRestore();
    }
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    receipts = moduleFixture.get(ReceiptsService);
    matcher = moduleFixture.get(ReceiptMatchService);
    owner = await registerAccount(app, email, 'Member One');
  });

  afterEach(async () => {
    await receiptRows().delete({ workspaceId: owner.workspaceId });
    await transactions().delete({ workspaceId: owner.workspaceId });
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('attaches the receipt to the row picked in another currency; the row keeps its amount', async () => {
    const bank = await bankRow();
    const id = await receiptOf();

    const matches = await as(request(server()).get(`/receipts/${id}/transaction-matches`)).expect(
      200,
    );
    expect(matches.body.suggestion).toBeNull();
    expect(matches.body.data.map((row: { id: string }) => row.id)).toContain(bank.id);

    const before = await transactions().countBy({ workspaceId: owner.workspaceId });
    const approved = await as(request(server()).post(`/receipts/${id}/approve`))
      .send({ transactionId: bank.id })
      .expect(201);
    expect(approved.body.attached).toBe(true);
    expect(await transactions().countBy({ workspaceId: owner.workspaceId })).toBe(before);
    const row = await transactions().findOneByOrFail({ id: bank.id });
    expect(Number(row.amount)).toBe(BANK_AMOUNT);
    expect(row.currency).toBe('USD');
  });

  it('offers only rows that count: none pending at the bank or on a statement not read', async () => {
    const plain = await bankRow({ counterpartyName: `${SHOP} plain` });
    const pending = await bankRow({ counterpartyName: `${SHOP} pending`, isPending: true });
    const failed = await bankRow({
      counterpartyName: `${SHOP} failed`,
      statementId: (await statement(StatementStatus.ERROR)).id,
    });
    const reading = await bankRow({
      counterpartyName: `${SHOP} reading`,
      statementId: (await statement(StatementStatus.PROCESSING)).id,
    });
    const id = await receiptOf();

    const matches = await as(request(server()).get(`/receipts/${id}/transaction-matches`)).expect(
      200,
    );
    const offered = matches.body.data.map((row: { id: string }) => row.id);
    expect(offered).toContain(plain.id);
    expect(offered).not.toContain(pending.id);
    expect(offered).not.toContain(failed.id);
    expect(offered).not.toContain(reading.id);
  });

  it('neither offers nor takes a crypto row the person does not count as spending', async () => {
    const [wallet] = await dataSource.query(
      `INSERT INTO crypto_wallets (workspace_id, address, chain_id, label)
       VALUES ($1, $2, 1, 'Test wallet') RETURNING id`,
      [owner.workspaceId, `0x${'ab'.repeat(20)}`],
    );
    const fee = await bankRow({ cryptoWalletId: wallet.id, countsAsFlow: false });
    const id = await receiptOf();

    const matches = await as(request(server()).get(`/receipts/${id}/transaction-matches`)).expect(
      200,
    );
    expect(matches.body.data).toEqual([]);
    const refused = await as(request(server()).post(`/receipts/${id}/approve`))
      .send({ transactionId: fee.id })
      .expect(409);
    expect(refused.body.error?.code ?? refused.body.code).toBe('RECEIPT_ATTACH_TARGET_NOT_COUNTED');

    await transactions().update(fee.id, { countsAsFlow: true });
    await as(request(server()).post(`/receipts/${id}/approve`))
      .send({ transactionId: fee.id })
      .expect(201);
  });

  it('keeps the amount of a picked row with no statement when the receipt is edited', async () => {
    const paidInHand = await bankRow();
    const id = await receiptOf();
    await as(request(server()).post(`/receipts/${id}/approve`))
      .send({ transactionId: paidInHand.id })
      .expect(201);

    await as(request(server()).patch(`/receipts/${id}`))
      .send({ parsedData: { amount: RECEIPT_TOTAL + 1 } })
      // An attached receipt's figures are locked (#1804).
      .expect(409);

    const row = await transactions().findOneByOrFail({ id: paidInHand.id });
    expect(Number(row.amount)).toBe(BANK_AMOUNT);
    expect(row.currency).toBe('USD');
  });

  it.each([
    ['a duplicate', { isDuplicate: true }, 'RECEIPT_ATTACH_TARGET_DUPLICATE'],
    ['a transfer leg', { transferPairId: randomUUID() }, 'RECEIPT_ATTACH_TARGET_TRANSFER'],
    ['a split part', { splitGroupId: randomUUID() }, 'RECEIPT_ATTACH_TARGET_SPLIT_PART'],
    [
      'money coming in',
      { transactionType: TransactionType.INCOME },
      'RECEIPT_ATTACH_TARGET_OTHER_DIRECTION',
    ],
  ] as Array<[string, Partial<Transaction>, string]>)(
    'refuses %s picked by hand and books nothing',
    async (_, over, code) => {
      const bank = await bankRow(over);
      const id = await receiptOf();
      const before = await transactions().countBy({ workspaceId: owner.workspaceId });

      const refused = await as(request(server()).post(`/receipts/${id}/approve`))
        .send({ transactionId: bank.id })
        .expect(409);

      expect(refused.body.error?.code ?? refused.body.code).toBe(code);
      expect(await transactions().countBy({ workspaceId: owner.workspaceId })).toBe(before);
      const receipt = await receiptRows().findOneByOrFail({ id });
      expect(receipt.transactionId).toBeNull();
    },
  );

  it.each([
    ['pending at the bank', async () => ({ isPending: true }), 'RECEIPT_ATTACH_TARGET_PENDING'],
    [
      'on a statement still being read',
      async () => ({ statementId: (await statement(StatementStatus.PROCESSING)).id }),
      'RECEIPT_ATTACH_TARGET_STATEMENT_READING',
    ],
    [
      'on a statement that could not be read',
      async () => ({ statementId: (await statement(StatementStatus.ERROR)).id }),
      'RECEIPT_ATTACH_TARGET_STATEMENT_FAILED',
    ],
    [
      'on a statement in the trash',
      async () => {
        const trashed = await statement(StatementStatus.COMPLETED);
        await dataSource.getRepository(Statement).update(trashed.id, { deletedAt: new Date() });
        return { statementId: trashed.id };
      },
      'RECEIPT_ATTACH_TARGET_STATEMENT_TRASHED',
    ],
  ] as Array<[string, () => Promise<Partial<Transaction>>, string]>)(
    'refuses a row %s picked by hand, so the receipt is never approved onto nothing',
    async (_, over, code) => {
      const bank = await bankRow(await over());
      const id = await receiptOf();

      const refused = await as(request(server()).post(`/receipts/${id}/approve`))
        .send({ transactionId: bank.id })
        .expect(409);

      expect(refused.body.error?.code ?? refused.body.code).toBe(code);
      const receipt = await receiptRows().findOneByOrFail({ id });
      expect(receipt.transactionId).toBeNull();
      expect(receipt.status).toBe('draft');
    },
  );

  /** The suggestion an earlier read of the picker stored, naming `rowIds`. */
  const storeSuggestion = (id: string, rowIds: string[]) =>
    dataSource.query(
      `UPDATE receipts SET metadata = jsonb_set(COALESCE(metadata, '{}'::jsonb), '{transactionMatch}', $1::jsonb) WHERE id = $2`,
      [
        JSON.stringify({
          transactionIds: rowIds,
          kind: 'single',
          score: 1,
          computedAt: new Date().toISOString(),
        }),
        id,
      ],
    );

  it('approves onto the stored suggestion when the approve names no row and the row counts', async () => {
    const bank = await bankRow();
    const id = await receiptOf();
    await storeSuggestion(id, [bank.id]);

    const approved = await as(request(server()).post(`/receipts/${id}/approve`)).send({}).expect(201);

    expect(approved.body.attached).toBe(true);
    expect((await receiptRows().findOneByOrFail({ id })).transactionId).toBe(bank.id);
  });

  it.each([
    ['marked a duplicate', (bank: Transaction) => transactions().update(bank.id, { isDuplicate: true })],
    [
      'a transfer leg',
      (bank: Transaction) => transactions().update(bank.id, { transferPairId: randomUUID() }),
    ],
    ['a split part', (bank: Transaction) => transactions().update(bank.id, { splitGroupId: randomUUID() })],
    [
      'on a statement still being read',
      async (bank: Transaction) =>
        transactions().update(bank.id, {
          statementId: (await statement(StatementStatus.PROCESSING)).id,
        }),
    ],
    [
      'on a statement that could not be read',
      async (bank: Transaction) =>
        transactions().update(bank.id, { statementId: (await statement(StatementStatus.ERROR)).id }),
    ],
    [
      'on a statement in the trash',
      async (bank: Transaction) => {
        const trashed = await statement(StatementStatus.COMPLETED);
        await dataSource.getRepository(Statement).update(trashed.id, { deletedAt: new Date() });
        await transactions().update(bank.id, { statementId: trashed.id });
      },
    ],
  ] as Array<[string, (bank: Transaction) => Promise<unknown>]>)(
    'refuses an approve naming no row when the stored suggestion is now %s, and books nothing',
    async (_, spoil) => {
      const bank = await bankRow();
      const id = await receiptOf();
      await storeSuggestion(id, [bank.id]);
      await spoil(bank);
      const before = await transactions().countBy({ workspaceId: owner.workspaceId });

      const refused = await as(request(server()).post(`/receipts/${id}/approve`)).send({}).expect(409);

      expect(refused.body.error?.code ?? refused.body.code).toBe('RECEIPT_SUGGESTION_STALE');
      expect(await transactions().countBy({ workspaceId: owner.workspaceId })).toBe(before);
      const receipt = await receiptRows().findOneByOrFail({ id });
      expect(receipt.transactionId).toBeNull();
      expect(receipt.status).toBe('draft');
    },
  );

  it('books the expense when no suggested row exists any more: a deleted row never counts', async () => {
    const bank = await bankRow();
    // A total no other row of the workspace is near.
    const id = await receiptOf(913.17);
    await storeSuggestion(id, [bank.id]);
    await transactions().delete(bank.id);

    const approved = await as(request(server()).post(`/receipts/${id}/approve`)).send({}).expect(201);

    expect(approved.body.attached).toBe(false);
    const receipt = await receiptRows().findOneByOrFail({ id });
    expect(receipt.status).toBe('approved');
    expect(receipt.transactionId).not.toBe(bank.id);
    expect(receipt.createdTransaction).toBe(true);
  });

  it('refuses when only some suggested rows are gone: the rest would be paid twice', async () => {
    const first = await bankRow();
    const second = await bankRow();
    const id = await receiptOf();
    await storeSuggestion(id, [first.id, second.id]);
    await transactions().delete(first.id);
    const before = await transactions().countBy({ workspaceId: owner.workspaceId });

    const refused = await as(request(server()).post(`/receipts/${id}/approve`)).send({}).expect(409);

    expect(refused.body.error?.code ?? refused.body.code).toBe('RECEIPT_SUGGESTION_STALE');
    expect(await transactions().countBy({ workspaceId: owner.workspaceId })).toBe(before);
  });

  it('says to wait when the stored suggestion is still pending at the bank, and books nothing', async () => {
    const bank = await bankRow();
    const id = await receiptOf();
    await storeSuggestion(id, [bank.id]);
    await transactions().update(bank.id, { isPending: true });
    const before = await transactions().countBy({ workspaceId: owner.workspaceId });

    const refused = await as(request(server()).post(`/receipts/${id}/approve`)).send({}).expect(409);

    expect(refused.body.error?.code ?? refused.body.code).toBe('RECEIPT_SUGGESTION_PENDING');
    expect(await transactions().countBy({ workspaceId: owner.workspaceId })).toBe(before);
    expect((await receiptRows().findOneByOrFail({ id })).status).toBe('draft');
  });

  it('bulk approve skips a receipt whose stored suggestion stopped counting, and says why', async () => {
    const bank = await bankRow();
    const id = await receiptOf();
    await storeSuggestion(id, [bank.id]);
    await transactions().update(bank.id, { isDuplicate: true });
    const before = await transactions().countBy({ workspaceId: owner.workspaceId });

    const bulk = await as(request(server()).post('/receipts/bulk-approve'))
      .send({ receiptIds: [id] })
      .expect(201);

    expect(bulk.body).toMatchObject({ approved: 0, failed: 1 });
    expect(bulk.body.errors[0].error).toBe(
      "The suggested bank transaction can't take this receipt any more. Open the receipt to pick a bank row or book it as new",
    );
    expect(await transactions().countBy({ workspaceId: owner.workspaceId })).toBe(before);
    expect((await receiptRows().findOneByOrFail({ id })).status).toBe('draft');
  });

  it('reads the picker for a receipt whose metadata is a JSON null', async () => {
    const id = await receiptOf();
    await dataSource.query(`UPDATE receipts SET metadata = 'null'::jsonb WHERE id = $1`, [id]);

    await as(request(server()).get(`/receipts/${id}/transaction-matches`)).expect(200);

    const [row] = await dataSource.query('SELECT metadata FROM receipts WHERE id = $1', [id]);
    expect(row.metadata).toEqual({ transactionMatch: null });
  });

  it("shows a prepaid invoice's suggested payment weeks back among the rows, so the page can show it", async () => {
    // Paid in full ahead: the matcher looks 30 days back, the picker one week either side.
    const early = await bankRow({
      transactionDate: new Date('2026-11-02'),
      currency: 'GBP',
      amount: RECEIPT_TOTAL,
      debit: RECEIPT_TOTAL,
    });
    const id = await receiptOf(RECEIPT_TOTAL, { einvoice: { amountDue: 0 } });

    const matches = await as(request(server()).get(`/receipts/${id}/transaction-matches`)).expect(
      200,
    );
    expect(matches.body.suggestion?.transactionIds).toEqual([early.id]);
    const offered = matches.body.data.map((row: { id: string }) => row.id);
    for (const suggested of matches.body.suggestion.transactionIds) {
      expect(offered).toContain(suggested);
    }
  });

  it('reading the picker after an approve leaves the approved receipt as it was', async () => {
    const bank = await bankRow();
    const id = await receiptOf();
    await receipts.approve(id, owner.workspaceId, owner.userId, { attachTo: bank.id });
    // A suggestion only an untouched approved receipt still carries: any rewrite would replace it.
    const frozen = { transactionIds: [bank.id], kind: 'single', computedAt: '2026-01-01T00:00:00.000Z' };
    await dataSource.query(
      `UPDATE receipts SET metadata = jsonb_set(COALESCE(metadata, '{}'::jsonb), '{transactionMatch}', $1::jsonb) WHERE id = $2`,
      [JSON.stringify(frozen), id],
    );

    await as(request(server()).get(`/receipts/${id}/transaction-matches`)).expect(200);

    const after = await receiptRows().findOneByOrFail({ id });
    expect(after.metadata?.transactionMatch).toEqual(frozen);
  });

  it('reading the picker writes nothing onto a receipt put in the trash meanwhile', async () => {
    const id = await receiptOf();
    const frozen = { transactionIds: [randomUUID()], kind: 'single', computedAt: '2026-01-01T00:00:00.000Z' };
    await dataSource.query(
      `UPDATE receipts SET metadata = jsonb_set(COALESCE(metadata, '{}'::jsonb), '{transactionMatch}', $1::jsonb) WHERE id = $2`,
      [JSON.stringify(frozen), id],
    );

    await refreshPausedWhile(id, () => receiptRows().softDelete({ id }));

    const after = await receiptRows().findOneOrFail({ where: { id }, withDeleted: true });
    expect(after.deletedAt).not.toBeNull();
    expect(after.metadata?.transactionMatch).toEqual(frozen);
  });

  it('reading the picker keeps an amount corrected meanwhile', async () => {
    const id = await receiptOf();
    const corrected = RECEIPT_TOTAL + 6;
    await refreshPausedWhile(id, async () => {
      const receipt = await receiptRows().findOneByOrFail({ id });
      await receipts.update(
        id,
        owner.workspaceId,
        { parsedData: { ...receipt.parsedData, amount: corrected } },
        owner.userId,
      );
    });
    const after = await receiptRows().findOneByOrFail({ id });
    expect(after.parsedData?.amount).toBe(corrected);
  });

  it('reading the picker keeps an approve made meanwhile, so a second approve books nothing', async () => {
    const bank = await bankRow();
    const id = await receiptOf();
    await refreshPausedWhile(id, () =>
      receipts.approve(id, owner.workspaceId, owner.userId, { attachTo: bank.id }),
    );
    const after = await receiptRows().findOneByOrFail({ id });
    expect(after.status).toBe('approved');
    expect(after.transactionId).toBe(bank.id);

    const before = await transactions().countBy({ workspaceId: owner.workspaceId });
    await receipts.approve(id, owner.workspaceId, owner.userId, { attachTo: null });
    expect(await transactions().countBy({ workspaceId: owner.workspaceId })).toBe(before);
  });
});
