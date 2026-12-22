import { randomUUID } from 'node:crypto';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { PayeesOverviewService } from '../../src/modules/payees/payees-overview.service';
import {
  CryptoWallet,
  Payable,
  PayableDirection,
  PayableStatus,
  Transaction,
  TransactionType,
} from '../../src/entities';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * Money that names nobody (an invoice read by its number, a crypto address
 * nobody named) on the Payees page: it has a line of its own, so the page's
 * total is the month's income or spending on Reports.
 */
describe('Payees page: rows without a payee (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = {
    owner: `no-payee-${stamp}@example.com`,
    partner: `no-payee-partner-${stamp}@example.com`,
  };
  let owner: E2eAccount;
  let partner: E2eAccount;
  let expenseCategoryId: string;

  const store = 'ACME Store';
  const bakery = 'Example Bakery';
  const client = 'Example Client';
  const nameless = 'Invoice number 12345';
  // A month per case, so no case moves another's totals.
  const mixed = '2026-05';
  const onlyNameless = '2026-04';
  const unrated = '2026-03';
  const hidden = '2026-02';
  const refunded = '2026-01';

  const spent = { store: [30, 20], bakery: 5, nameless: 40, refund: 10 };
  const received = { client: 1290, nameless: 210, crypto: 600 };
  const secret = { withPayee: 25, nameless: 70, atStore: 9 };
  const shared = { store: 12, nameless: 8 };

  const as = (account: E2eAccount, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();
  const read = async (path: string, account = owner) =>
    (await as(account, request(server()).get(path)).expect(200)).body;
  const overview = (query: string, account = owner) => read(`/payees/overview?${query}`, account);
  const lastOf = (month: string) => {
    const [year, index] = month.split('-').map(Number);
    return new Date(Date.UTC(year, index, 0)).toISOString().slice(0, 10);
  };

  /** The same month on the cash-flow map and on the Top payees table. */
  const reported = async (month: string, type: 'expense' | 'income', account = owner) => {
    const [year, index] = month.split('-').map(Number);
    const last = new Date(Date.UTC(year, index, 0)).toISOString().slice(0, 10);
    const days = `dateFrom=${month}-01&dateTo=${last}`;
    const map = await read(`/reports/cash-flow-map?${days}`, account);
    const top = await read(`/reports/top-leaderboard?${days}&type=${type}&groupBy=payee`, account);
    return { map: map[type].total as number, top: top.totals.total as number };
  };

  const book = (
    month: string,
    counterpartyName: string,
    amount: number,
    fields: Partial<Transaction> = {},
  ) => {
    const income = fields.transactionType === TransactionType.INCOME;
    const repo = dataSource.getRepository(Transaction);
    return repo.save(
      repo.create({
        workspaceId: owner.workspaceId,
        transactionDate: new Date(`${month}-10`),
        counterpartyName,
        paymentPurpose: counterpartyName,
        debit: income ? null : amount,
        credit: income ? amount : null,
        amount,
        currency: 'EUR',
        transactionType: TransactionType.EXPENSE,
        isVerified: true,
        ...fields,
      }),
    );
  };

  const memberId = async (account: E2eAccount): Promise<string> => {
    const [row] = await dataSource.query(
      'SELECT id FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
      [owner.workspaceId, account.userId],
    );
    return row.id;
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);

    owner = await registerAccount(app, emails.owner, 'Member One');
    partner = await registerAccount(app, emails.partner, 'Member Two');
    await dataSource.query("UPDATE workspaces SET currency = 'EUR' WHERE id = $1", [
      owner.workspaceId,
    ]);
    const invite = await as(
      owner,
      request(server()).post(`/workspaces/${owner.workspaceId}/invitations`),
    )
      .send({ email: partner.email, role: 'member' })
      .expect(201);
    await request(server())
      .post(`/workspaces/invitations/${invite.body.invitation.token}/accept`)
      .set('Authorization', `Bearer ${partner.token}`)
      .expect(200);
    expenseCategoryId = (await read('/categories?type=expense'))[0].id;

    for (const amount of spent.store) await book(mixed, store, amount);
    await book(mixed, bakery, spent.bakery);
    await book(mixed, nameless, spent.nameless);
    // Money back on it: the category is one of spending.
    await book(mixed, nameless, spent.refund, {
      transactionType: TransactionType.INCOME,
      categoryId: expenseCategoryId,
    });
    const income = { transactionType: TransactionType.INCOME };
    await book(mixed, client, received.client, income);
    await book(mixed, nameless, received.nameless, income);
    // A transfer from an address nobody named, counted because it pays an invoice.
    const wallet = await dataSource.getRepository(CryptoWallet).save({
      workspaceId: owner.workspaceId,
      address: '0x0000000000000000000000000000000000c0ffee',
      label: 'Example wallet',
    });
    const paid = await book(mixed, '0x1111…1111', received.crypto, {
      ...income,
      cryptoWalletId: wallet.id,
      cryptoAsset: 'EURC',
      cryptoTxHash: `0x${stamp}`,
      counterpartyAccount: `0x${'1'.repeat(40)}`,
      counterpartyBank: 'Ethereum',
    });
    await dataSource.getRepository(Payable).save({
      workspaceId: owner.workspaceId,
      createdById: owner.userId,
      vendor: client,
      amount: received.crypto,
      paidAmount: received.crypto,
      currency: 'EUR',
      direction: PayableDirection.RECEIVABLE,
      status: PayableStatus.PAID,
      linkedTransactionId: paid.id,
    });
    expect(paid.payeeId ?? null).toBeNull();
    expect(paid.payeeKey).toMatch(/^crypto:/);
    // Not money of the month: still in Review.
    await book(mixed, nameless, 777, { isVerified: false });
    // Nothing paid: Reports count no payment, nor does the page.
    await book(mixed, nameless, 0);
    await book(mixed, bakery, 0);
    // Listed, never counted: a duplicate and a payment still pending.
    await book(mixed, nameless, 55, { isDuplicate: true });
    await book(mixed, nameless, 66, { isPending: true });

    await book(onlyNameless, nameless, spent.nameless);

    await book(refunded, nameless, spent.refund, {
      transactionType: TransactionType.INCOME,
      categoryId: expenseCategoryId,
    });

    await book(unrated, store, spent.bakery);
    await book(unrated, nameless, spent.nameless, { currency: 'ZZM' });

    const mine = { isPrivate: true, ownerMemberId: await memberId(partner) };
    await book(hidden, store, shared.store);
    await book(hidden, nameless, shared.nameless);
    await book(hidden, 'Example Florist', secret.withPayee, mine);
    await book(hidden, nameless, secret.nameless, mine);
    // At a payee the owner sees too: their figure must not grow by it.
    await book(hidden, store, secret.atStore, mine);
  });

  afterAll(async () => {
    if (dataSource) {
      for (const email of Object.values(emails)) {
        await deleteUserByEmail(dataSource, email);
      }
    }
    await app.close();
  });

  it('adds up to the income of the same month on Reports, unnamed senders on a line of their own', async () => {
    const result = await overview(`month=${mixed}&direction=income`);
    const total = received.client + received.nameless + received.crypto;

    expect(result.totalAmount).toBe(total);
    expect(await reported(mixed, 'income')).toEqual({ map: total, top: total });
    expect(result.rows.map((row: { name: string }) => row.name)).toEqual([client]);
    expect(result.totalPayees).toBe(1);
    expect(result.withoutPayee).toEqual({
      count: 2,
      amount: received.nameless + received.crypto,
      lastSeen: `${mixed}-10`,
    });
    expect(result.months).toContainEqual({ month: mixed, count: 3 });
  });

  it('adds up to the spending of the same month on Reports, a refund taken off the line', async () => {
    const result = await overview(`month=${mixed}`);
    const [first, second] = spent.store;
    const total = first + second + spent.bakery + spent.nameless - spent.refund;

    expect(result.totalAmount).toBe(total);
    expect(await reported(mixed, 'expense')).toEqual({ map: total, top: total });
    expect(result.rows.map((row: { name: string }) => row.name)).toEqual([store, bakery]);
    expect(result.rows[1]).toMatchObject({ count: 1, amount: spent.bakery });
    // One payment; the refund lowers the sum, as it does for a payee.
    expect(result.withoutPayee).toMatchObject({ count: 1, amount: spent.nameless - spent.refund });
    const listed = result.rows.reduce((sum: number, row: { count: number }) => sum + row.count, 0);
    expect(result.months).toContainEqual({
      month: mixed,
      count: listed + result.withoutPayee.count,
    });
  });

  it('keeps the line out of the pages and the number of payees', async () => {
    const [first, second] = await Promise.all([
      overview(`month=${mixed}&limit=1&page=1`),
      overview(`month=${mixed}&limit=1&page=2`),
    ]);

    expect([first, second].map(page => page.rows.map((row: { name: string }) => row.name))).toEqual(
      [[store], [bakery]],
    );
    expect([first.totalPayees, second.totalPayees]).toEqual([2, 2]);
    expect(second.totalAmount).toBe(first.totalAmount);
  });

  it('leaves the line out of a search by name', async () => {
    const result = await overview(`month=${mixed}&search=bak`);

    expect(result).toMatchObject({ totalAmount: spent.bakery, withoutPayee: null });
  });

  it('shows a month where nobody was named, and none where everybody was', async () => {
    expect(await overview(`month=${onlyNameless}`)).toMatchObject({
      rows: [],
      totalPayees: 0,
      totalAmount: spent.nameless,
      withoutPayee: { count: 1, amount: spent.nameless },
    });
    expect((await overview(`month=${onlyNameless}&direction=income`)).withoutPayee).toBeNull();
  });

  it('goes below zero in a month that only got money back', async () => {
    const result = await overview(`month=${refunded}`);

    expect(result.totalAmount).toBe(-spent.refund);
    expect(result.withoutPayee).toMatchObject({ count: 0, amount: -spent.refund });
    expect((await reported(refunded, 'expense')).top).toBe(-spent.refund);
  });

  it('counts a transfer fee while its sent leg counts, as Reports do', async () => {
    const month = '2025-12';
    const fee = { counted: 3, waiting: 13 };
    const move = async (amount: number, isVerified: boolean) => {
      const transferPairId = randomUUID();
      const sent = await book(month, nameless, amount, { transferPairId, isVerified });
      await book(month, nameless, amount, {
        transferPairId,
        isVerified,
        transactionType: TransactionType.INCOME,
      });
      return sent;
    };
    const moved = await move(100, true);
    const waiting = await move(200, false);
    await book(month, nameless, fee.counted, { transferFeeOfId: moved.id });
    // Its sent leg is still in Review, so the fee is not money of the month yet.
    await book(month, nameless, fee.waiting, { transferFeeOfId: waiting.id });

    const result = await overview(`month=${month}`);
    expect(result).toMatchObject({
      totalAmount: fee.counted,
      withoutPayee: { count: 1, amount: fee.counted },
    });
    expect(await reported(month, 'expense')).toEqual({ map: fee.counted, top: fee.counted });
  });

  it('gives no total while a row without a payee has no rate, and still ranks the payees', async () => {
    const result = await overview(`month=${unrated}`);

    expect(result.totalAmount).toBeNull();
    expect(result.missingRates).toEqual(['ZZM']);
    expect(result.withoutPayee).toMatchObject({ count: 1, amount: null });
    expect(result.rows).toEqual([expect.objectContaining({ name: store, amount: spent.bakery })]);
  });

  it("counts another member's private rows under the placeholder, naming nothing of them", async () => {
    const whole =
      shared.store + shared.nameless + secret.withPayee + secret.nameless + secret.atStore;
    const forOwner = await overview(`month=${hidden}`);
    expect(forOwner).toMatchObject({
      totalPayees: 1,
      totalAmount: whole,
      rows: [expect.objectContaining({ name: store, count: 1, amount: shared.store })],
      withoutPayee: { count: 1, amount: shared.nameless },
      othersPrivate: {
        count: 3,
        amount: secret.withPayee + secret.nameless + secret.atStore,
        lastSeen: `${hidden}-10`,
      },
    });
    expect((await reported(hidden, 'expense')).map).toBe(whole);
    expect(forOwner.months).toContainEqual({ month: hidden, count: 5 });

    // Whose rows they are sees them by name, and the same total.
    const forPartner = await overview(`month=${hidden}`, partner);
    expect(forPartner).toMatchObject({
      totalPayees: 2,
      totalAmount: whole,
      withoutPayee: { count: 2, amount: shared.nameless + secret.nameless },
      othersPrivate: null,
    });
    expect((await reported(hidden, 'expense', partner)).map).toBe(whole);
    const florist = forPartner.rows.find((row: { name: string }) => row.name === 'Example Florist');
    expect(florist).toMatchObject({ amount: secret.withPayee });
    expect(forPartner.rows.find((row: { name: string }) => row.name === store)).toMatchObject({
      amount: shared.store + secret.atStore,
    });
    // Nothing in the owner's answer says where the money went.
    expect(JSON.stringify(forOwner)).not.toContain('Florist');
    expect(JSON.stringify(forOwner)).not.toContain(florist.id);
  });

  it('counts every private row as somebody else\'s for a reader who is no member', async () => {
    const forNobody = await app
      .get(PayeesOverviewService)
      .overview(owner.workspaceId, { month: hidden }, null);

    expect(forNobody).toMatchObject({
      totalPayees: 1,
      rows: [expect.objectContaining({ name: store, amount: shared.store })],
      othersPrivate: { count: 3, amount: secret.withPayee + secret.nameless + secret.atStore },
    });
    expect(JSON.stringify(forNobody)).not.toContain('Florist');
  });

  it("finds no payee of another member's private rows by name, nor their sum", async () => {
    expect(await overview(`month=${hidden}&search=Florist`)).toMatchObject({
      rows: [],
      totalPayees: 0,
      totalAmount: 0,
      withoutPayee: null,
      othersPrivate: null,
    });
    const forPartner = await overview(`month=${hidden}&search=Florist`, partner);
    expect(forPartner.rows.map((row: { name: string }) => row.name)).toEqual(['Example Florist']);
    // A payee's own card still leaves them out: the owner's ACME Store has its four rows.
    const storeId = (await overview(`month=${hidden}`)).rows[0].id;
    expect((await read(`/payees/${storeId}/summary`)).count).toBe(4);
    expect((await read(`/payees/${storeId}/summary`, partner)).count).toBe(5);
  });

  /** What the "No payee" line links to: the month, its side, the rows without a payee. */
  const opened = async (month: string, side: 'expense' | 'income', account = owner) => {
    const query = `startDate=${month}-01&endDate=${lastOf(month)}&noPayee=true&side=${side}`;
    const [list, totals] = await Promise.all([
      read(`/transactions?${query}&limit=100`, account),
      read(`/transactions/totals?${query}`, account),
    ]);
    return { list, totals };
  };

  it('opens on the rows the spending line is made of, the summary equal to the line', async () => {
    const { withoutPayee } = await overview(`month=${mixed}`);
    const { list, totals } = await opened(mixed, 'expense');

    expect(totals.currencies).toEqual([
      { currency: 'EUR', spending: withoutPayee.amount, income: 0 },
    ]);
    // The payment, the refund, and rows that count for nothing (in Review, of 0, a duplicate,
    // pending): the note under the totals names them, and the line counts one payment.
    expect(list.data.map((row: { amount: string }) => Number(row.amount)).sort()).toEqual(
      [0, spent.refund, spent.nameless, 777, 55, 66].sort(),
    );
    expect(totals).toMatchObject({ rows: 6, unconfirmed: 1 });
    expect(withoutPayee.count).toBe(1);
  });

  it('opens on the rows the income line is made of, the summary equal to the line', async () => {
    const { withoutPayee } = await overview(`month=${mixed}&direction=income`);
    const { list, totals } = await opened(mixed, 'income');

    expect(totals.currencies).toEqual([
      { currency: 'EUR', spending: 0, income: withoutPayee.amount },
    ]);
    expect(list.data).toHaveLength(withoutPayee.count);
  });
});
