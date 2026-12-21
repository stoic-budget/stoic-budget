import { randomUUID } from 'node:crypto';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import {
  CryptoWallet,
  Payable,
  PayableDirection,
  PayableStatus,
  Transaction,
  TransactionType,
  TransferPairSource,
} from '../../src/entities';
import { ClearCountsAsFlowOnPair1796251300000 } from '../../src/migrations/1796251300000-ClearCountsAsFlowOnPair';
import { writeTransferPairs } from '../../src/modules/transactions/services/transfer-pair-writer';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * A crypto payment the person counts as spending joins every income and
 * spending figure; a swap or a move between own wallets never does, and a row
 * without an amount has nothing to count. Counting it is a choice by hand,
 * written to the row's history and put back from there.
 */
describe('Count a crypto row as income or spending (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const email = `crypto-flow-${stamp}@example.com`;
  let owner: E2eAccount;
  let cryptoWalletId: string;

  const dinner = 40;
  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();
  const today = new Date().toISOString().slice(0, 10);
  const [year, month] = today.split('-').map(Number);

  const monthlyExpense = async () =>
    (await as(request(server()).get(`/reports/monthly?year=${year}&month=${month}`)).expect(200))
      .body.comparison.currentPeriod.expense as number;
  const stored = (id: string) => dataSource.getRepository(Transaction).findOneByOrFail({ id });
  const setCounted = (id: string, countsAsFlow: boolean) =>
    as(request(server()).put(`/transactions/${id}`)).send({ countsAsFlow });

  /** A synced crypto row of the owner's wallet, confirmed as sync leaves it. */
  async function cryptoRow(fields: Partial<Transaction> = {}): Promise<string> {
    const repo = dataSource.getRepository(Transaction);
    const saved = await repo.save(
      repo.create({
        workspaceId: owner.workspaceId,
        cryptoWalletId,
        cryptoAsset: 'USDT',
        cryptoTxHash: `0x${randomUUID().replaceAll('-', '')}`,
        transactionDate: new Date(today),
        counterpartyName: '0x1111…2222',
        paymentPurpose: 'USDT sent',
        currency: 'USD',
        transactionType: TransactionType.EXPENSE,
        amount: dinner,
        debit: dinner,
        isVerified: true,
        ...fields,
      }),
    );
    return saved.id;
  }

  /** The bank side of a move, unpaired unless told otherwise. */
  const arrivalRow = (fields: Partial<Transaction> = {}) =>
    cryptoRow({
      cryptoWalletId: null,
      cryptoTxHash: null,
      transactionType: TransactionType.INCOME,
      debit: null,
      credit: dinner,
      paymentPurpose: 'Top-up from wallet',
      ...fields,
    });

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);

    owner = await registerAccount(app, email, 'Crypto Flow Owner');
    // Every figure in one currency, so no exchange rate is involved.
    await as(request(server()).patch(`/workspaces/${owner.workspaceId}`))
      .send({ currency: 'USD' })
      .expect(200);
    cryptoWalletId = (
      await dataSource.getRepository(CryptoWallet).save({
        workspaceId: owner.workspaceId,
        address: '0x0000000000000000000000000000000000c0ffee',
        label: 'Example wallet',
      })
    ).id;
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('counts a crypto payment once the person ticks it, and brings it back into budgets', async () => {
    const id = await cryptoRow({ excludedFromBudgets: true });
    const before = await monthlyExpense();

    const listed = await as(request(server()).get(`/transactions/${id}`)).expect(200);
    expect(listed.body).toMatchObject({ countsAsFlow: false, settlesBill: false });

    const updated = await setCounted(id, true).expect(200);

    expect(updated.body).toMatchObject({ countsAsFlow: true, excludedFromBudgets: false });
    expect((await stored(id)).budgetsSetByHand).toBe(true);
    expect(await monthlyExpense()).toBe(before + dinner);

    await setCounted(id, false).expect(200);
    expect(await monthlyExpense()).toBe(before);
  });

  it('refuses a bank row, a transfer leg and a row without an amount', async () => {
    const swapLeg = await cryptoRow({ transferPairId: randomUUID() });
    const unpriced = await cryptoRow({ amount: null, debit: null });
    const bankRow = await cryptoRow({ cryptoWalletId: null, cryptoAsset: null, cryptoTxHash: null });

    for (const id of [swapLeg, unpriced, bankRow]) {
      const refused = await setCounted(id, true).expect(400);
      expect(refused.body.error?.code ?? refused.body.code).toBe(
        'TRANSACTION_COUNTS_AS_FLOW_REFUSED',
      );
      // Not counting is always allowed.
      await setCounted(id, false).expect(200);
    }
  });

  it('skips the rows it may not count in a bulk update and answers the counted ones', async () => {
    const counted = await cryptoRow();
    const swapLeg = await cryptoRow({ transferPairId: randomUUID() });
    const unpriced = await cryptoRow({ amount: null, debit: null });

    const bulk = await as(request(server()).post('/transactions/bulk-update'))
      .send({
        items: [counted, swapLeg, unpriced].map(id => ({ id, updates: { countsAsFlow: true } })),
      })
      .expect(200);

    expect(bulk.body.map((row: { id: string }) => row.id)).toEqual([counted]);
    expect((await stored(swapLeg)).countsAsFlow).toBe(false);
    expect((await stored(unpriced)).countsAsFlow).toBe(false);
  });

  it('leaves the budgets choice to the rules when the tick does not change', async () => {
    const id = await cryptoRow();

    await setCounted(id, false).expect(200);

    expect((await stored(id)).budgetsSetByHand).toBe(false);
  });

  it('clears the tick when the row is linked as a transfer, so an unlink does not count it again', async () => {
    const id = await cryptoRow();
    const before = await monthlyExpense();
    await setCounted(id, true).expect(200);
    const arrival = await arrivalRow();

    await as(request(server()).post(`/transactions/${id}/link-transfer`))
      .send({ otherId: arrival })
      .expect(200);
    expect((await stored(id)).countsAsFlow).toBe(false);

    await as(request(server()).post(`/transactions/${id}/unlink-transfer`)).expect(200);
    expect((await stored(id)).countsAsFlow).toBe(false);
    expect(await monthlyExpense()).toBe(before);
  });

  it('clears the tick whatever pairs the row, a sync match as much as a hand link', async () => {
    const matched = await cryptoRow();
    await setCounted(matched, true).expect(200);
    await writeTransferPairs(
      dataSource.getRepository(Transaction),
      [{ outgoing: { id: matched }, incoming: { id: await arrivalRow() } }],
      TransferPairSource.AUTO,
    );
    // A row written already paired, and a tick written onto a paired row.
    const born = await cryptoRow({ countsAsFlow: true, transferPairId: randomUUID() });
    const ticked = await cryptoRow({ transferPairId: randomUUID() });
    await dataSource.query('UPDATE transactions SET counts_as_flow = true WHERE id = $1', [ticked]);

    for (const id of [matched, born, ticked]) {
      expect((await stored(id)).countsAsFlow).toBe(false);
    }
  });

  it('keeps the tick when the pairing loses its race to another one', async () => {
    const id = await cryptoRow();
    await setCounted(id, true).expect(200);
    const taken = await arrivalRow({ transferPairId: randomUUID() });

    const applied = await writeTransferPairs(
      dataSource.getRepository(Transaction),
      [{ outgoing: { id }, incoming: { id: taken } }],
      TransferPairSource.AUTO,
    );

    expect(applied).toBe(0);
    expect(await stored(id)).toMatchObject({ transferPairId: null, countsAsFlow: true });
  });

  it('unticks the rows that were ticked and paired before the rule', async () => {
    const migration = new ClearCountsAsFlowOnPair1796251300000();
    const runner = dataSource.createQueryRunner();
    try {
      await migration.down(runner);
      const id = await cryptoRow({ countsAsFlow: true, transferPairId: randomUUID() });
      await migration.up(runner);

      expect((await stored(id)).countsAsFlow).toBe(false);
    } finally {
      await runner.release();
    }
  });

  it('stops counting a row the person leaves out of budgets', async () => {
    const id = await cryptoRow();
    await setCounted(id, true).expect(200);

    await as(request(server()).put(`/transactions/${id}`))
      .send({ excludedFromBudgets: true })
      .expect(200);

    expect(await stored(id)).toMatchObject({ countsAsFlow: false, excludedFromBudgets: true });
  });

  it('writes the choice to the row history, and undoing it puts both flags back', async () => {
    const id = await cryptoRow({ excludedFromBudgets: true });
    await setCounted(id, true).expect(200);

    const history = await as(request(server()).get(`/transactions/${id}/history`)).expect(200);
    const entry = history.body.entries.find((item: { changes: Array<{ field: string }> }) =>
      item.changes.some(change => change.field === 'flows'),
    );
    expect(entry.changes).toContainEqual(
      expect.objectContaining({ field: 'flows', before: 'false', after: 'true' }),
    );
    expect(entry.changes).toContainEqual(
      expect.objectContaining({ field: 'budgets', before: 'true', after: 'false' }),
    );
    expect(entry.canUndo).toBe(true);

    await as(request(server()).post(`/transactions/${id}/history/${entry.id}/undo`)).expect(201);

    expect(await stored(id)).toMatchObject({ countsAsFlow: false, excludedFromBudgets: true });
  });

  it('says when a crypto row pays a bill, which counts it whatever the tick says', async () => {
    const id = await cryptoRow();
    const payables = dataSource.getRepository(Payable);
    await payables.save(
      payables.create({
        workspaceId: owner.workspaceId,
        createdById: owner.userId,
        vendor: 'ACME Hosting',
        amount: dinner,
        paidAmount: dinner,
        currency: 'USD',
        direction: PayableDirection.PAYABLE,
        status: PayableStatus.PAID,
        linkedTransactionId: id,
      }),
    );

    const listed = await as(request(server()).get(`/transactions/${id}`)).expect(200);

    expect(listed.body).toMatchObject({ countsAsFlow: false, settlesBill: true });
  });

  it('keeps every part of a split crypto row a crypto row, so a split moves no figure', async () => {
    const id = await cryptoRow();
    const before = await monthlyExpense();

    const split = await as(request(server()).post(`/transactions/${id}/split`))
      .send({ parts: [{ amount: 25 }, { amount: 15 }] })
      .expect(200);
    const parts = split.body as Array<{ id: string }>;

    // Unticked: neither part counts, as the whole did not.
    expect(await monthlyExpense()).toBe(before);
    for (const part of parts) {
      expect(await stored(part.id)).toMatchObject({ cryptoWalletId, countsAsFlow: false });
    }

    // Ticked: both count, and each can be unticked on its own.
    await setCounted(parts[0].id, true).expect(200);
    await setCounted(parts[1].id, true).expect(200);
    expect(await monthlyExpense()).toBe(before + dinner);
    await setCounted(parts[1].id, false).expect(200);
    expect(await monthlyExpense()).toBe(before + 25);

    // The parts disagree, so folding them back is refused until they agree.
    const refused = await as(request(server()).post(`/transactions/${id}/unsplit`)).expect(400);
    expect(refused.body.error.code).toBe('TRANSACTION_UNSPLIT_MIXED_FLOWS');
    await setCounted(parts[1].id, true).expect(200);
    await as(request(server()).post(`/transactions/${id}/unsplit`)).expect(200);
    expect(await monthlyExpense()).toBe(before + dinner);
  });

  it('refuses to split a crypto row that pays a bill, as its parts would not keep paying it', async () => {
    const id = await cryptoRow();
    const payables = dataSource.getRepository(Payable);
    await payables.save(
      payables.create({
        workspaceId: owner.workspaceId,
        createdById: owner.userId,
        vendor: 'ACME Hosting',
        amount: dinner,
        paidAmount: dinner,
        currency: 'USD',
        direction: PayableDirection.PAYABLE,
        status: PayableStatus.PAID,
        linkedTransactionId: id,
      }),
    );
    const before = await monthlyExpense();

    const refused = await as(request(server()).post(`/transactions/${id}/split`))
      .send({ parts: [{ amount: 25 }, { amount: 15 }] })
      .expect(400);

    expect(refused.body.error.code).toBe('TRANSACTION_SPLIT_SETTLES_BILL');
    expect(await monthlyExpense()).toBe(before);
  });
});
