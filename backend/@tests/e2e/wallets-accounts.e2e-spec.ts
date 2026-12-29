import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { countedSql, countedWhere } from '../../src/common/utils/counted-transactions.util';
import {
  BankName,
  FileType,
  Statement,
  StatementStatus,
} from '../../src/entities/statement.entity';
import {
  Transaction,
  TransactionType,
  TransferPairSource,
} from '../../src/entities/transaction.entity';
import { Workspace } from '../../src/entities/workspace.entity';
import { LedgerSyncService } from '../../src/modules/ledger/ledger-sync.service';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * Accounts end to end: an account's balance is its opening balance plus the
 * rows booked to it, a bank statement is offered to the account with its
 * number, attaching moves its rows in and reconciles against the closing
 * balance, and nothing crosses workspaces.
 */
describe('Accounts (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = {
    owner: `accounts-owner-${stamp}@example.com`,
    other: `accounts-other-${stamp}@example.com`,
    exporter: `accounts-exporter-${stamp}@example.com`,
    importer: `accounts-importer-${stamp}@example.com`,
    coverage: `accounts-coverage-${stamp}@example.com`,
    balances: `accounts-balances-${stamp}@example.com`,
    copies: `accounts-copies-${stamp}@example.com`,
    books: `accounts-books-${stamp}@example.com`,
  };
  let owner: E2eAccount;
  let other: E2eAccount;
  let currency: string;

  const accountNumber = 'DE00 0000 0000 0000 0001';
  const opening = 100;
  const income = 80;
  const spending = 30;
  const closing = opening + income - spending;

  const as = (account: E2eAccount, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', account.workspaceId);
  const server = () => app.getHttpServer();

  /** A parsed bank statement with one income and one spending row, held by no account. */
  async function seedStatement(
    account: E2eAccount,
    statementCurrency: string,
    overrides: Partial<Statement> = {},
  ): Promise<string> {
    const statement = await dataSource.getRepository(Statement).save(
      dataSource.getRepository(Statement).create({
        userId: account.userId,
        workspaceId: account.workspaceId,
        fileName: `everyday-${stamp}.csv`,
        filePath: '/dev/null',
        fileType: FileType.CSV,
        fileSize: 1,
        fileHash: `hash-${stamp}-${Math.random()}`,
        bankName: BankName.OTHER,
        accountNumber,
        currency: statementCurrency,
        statementDateFrom: new Date('2026-01-01'),
        statementDateTo: new Date('2026-01-31'),
        balanceStart: opening,
        balanceEnd: closing,
        totalTransactions: 2,
        status: StatementStatus.COMPLETED,
        ...overrides,
      }),
    );
    const rows = dataSource.getRepository(Transaction);
    const row = (date: string, type: TransactionType, amount: number) =>
      rows.create({
        workspaceId: account.workspaceId,
        statementId: statement.id,
        transactionDate: new Date(date),
        counterpartyName: 'ACME Store',
        paymentPurpose: 'Purchase',
        currency: statementCurrency,
        transactionType: type,
        amount,
        credit: type === TransactionType.INCOME ? amount : null,
        debit: type === TransactionType.EXPENSE ? amount : null,
        isVerified: true,
      });
    await rows.save([
      row('2026-01-10', TransactionType.INCOME, income),
      row('2026-01-20', TransactionType.EXPENSE, spending),
    ]);
    return statement.id;
  }

  /** The same statement uploaded again: each of its rows is flagged as a copy of the original's. */
  async function seedCopyOf(account: E2eAccount, originalId: string): Promise<string> {
    const copyId = await seedStatement(account, currency);
    const rows = dataSource.getRepository(Transaction);
    for (const copy of await rows.findBy({ statementId: copyId })) {
      const original = await rows.findOneByOrFail({
        statementId: originalId,
        transactionType: copy.transactionType,
      });
      await rows.update(copy.id, {
        isDuplicate: true,
        duplicateOfId: original.id,
        duplicateMatchType: 'exact',
      });
    }
    return copyId;
  }

  /** "Transfer to account" on the withdrawal of a statement. */
  async function moveWithdrawal(account: E2eAccount, statementId: string, walletId: string) {
    const withdrawal = await dataSource
      .getRepository(Transaction)
      .findOneByOrFail({ statementId, transactionType: TransactionType.EXPENSE });
    await as(
      account,
      request(server())
        .post(`/transactions/${withdrawal.id}/transfer-to-account`)
        .send({ walletId }),
    ).expect(200);
  }

  const trash = (account: E2eAccount, statementId: string) =>
    as(account, request(server()).post(`/statements/${statementId}/trash`)).expect(200);
  const restore = (account: E2eAccount, statementId: string) =>
    as(account, request(server()).post(`/statements/${statementId}/restore`)).expect(201);

  async function openCash(account: E2eAccount): Promise<string> {
    const cash = await as(
      account,
      request(server()).post('/wallets').send({ name: 'Cash', type: 'cash', currency }),
    ).expect(201);
    return cash.body.id;
  }

  async function listAccounts(account: E2eAccount) {
    return (await as(account, request(server()).get('/wallets')).expect(200)).body as Array<
      Record<string, any>
    >;
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);

    owner = await registerAccount(app, emails.owner, 'Member One');
    other = await registerAccount(app, emails.other, 'Member Two');
    currency = (await as(owner, request(server()).get('/wallets/summary')).expect(200)).body
      .currency;
  });

  afterAll(async () => {
    if (dataSource) {
      for (const email of Object.values(emails)) {
        await deleteUserByEmail(dataSource, email);
      }
    }
    await app.close();
  });

  it('offers a statement to the account with its number, then reconciles once attached', async () => {
    const created = await as(
      owner,
      request(server())
        .post('/wallets')
        .send({ name: 'Everyday', type: 'checking', accountNumber: '0001', initialBalance: opening }),
    ).expect(201);
    const walletId: string = created.body.id;
    const statementId = await seedStatement(owner, currency);

    const unlinked = (
      await as(owner, request(server()).get('/wallets/unlinked-statements')).expect(200)
    ).body;
    expect(unlinked).toEqual([
      expect.objectContaining({ id: statementId, suggestedWalletId: walletId, balanceEnd: closing }),
    ]);

    // Not attached yet: the account holds only its opening balance.
    expect((await listAccounts(owner))[0]).toMatchObject({ balance: opening, reconciliation: null });

    await as(
      owner,
      request(server()).post(`/wallets/${walletId}/statements`).send({ statementIds: [statementId] }),
    ).expect(201, { attached: 1 });

    const [account] = await listAccounts(owner);
    expect(account).toMatchObject({
      type: 'checking',
      balance: closing,
      transactionCount: 2,
      pendingReviewCount: 0,
      lastActivityAt: '2026-01-20',
      reconciliation: { statementId, statementBalance: closing, matches: true },
    });
    const series = (
      await as(owner, request(server()).get(`/wallets/${walletId}/series`)).expect(200)
    ).body;
    expect(series).toEqual([
      { date: '2026-01-10', balance: opening + income },
      { date: '2026-01-20', balance: closing },
    ]);
    expect(
      (await as(owner, request(server()).get('/wallets/unlinked-statements')).expect(200)).body,
    ).toEqual([]);
    const held = (
      await as(owner, request(server()).get(`/wallets/${walletId}/statements`)).expect(200)
    ).body;
    expect(held).toEqual([expect.objectContaining({ id: statementId, suggestedWalletId: walletId })]);
    const rowsOfAccount = (
      await as(
        owner,
        request(server()).get(`/transactions?walletId=${walletId}&running_balance=1`),
      ).expect(200)
    ).body.data as Array<{ runningBalance: string }>;
    expect(rowsOfAccount.map(row => Number(row.runningBalance)).sort((a, b) => a - b)).toEqual([
      closing,
      opening + income,
    ]);

    const summary = (await as(owner, request(server()).get('/wallets/summary')).expect(200)).body;
    expect(summary).toMatchObject({ currency, assets: closing, debts: 0, unconverted: [] });

    await as(
      owner,
      request(server()).delete(`/wallets/${walletId}/statements/${statementId}`),
    ).expect(200);
    expect((await listAccounts(owner))[0]).toMatchObject({ balance: opening, transactionCount: 0 });
    const rows = await dataSource.getRepository(Transaction).findBy({ statementId });
    expect(rows.every(row => row.walletId === null)).toBe(true);
  });

  it('creates an account straight from found statements', async () => {
    const statementId = await seedStatement(other, 'EUR');
    const created = await as(
      other,
      request(server())
        .post('/wallets')
        .send({ name: 'Savings', type: 'savings', currency: 'EUR', initialBalance: opening, statementIds: [statementId] }),
    ).expect(201);

    const statement = await dataSource.getRepository(Statement).findOneByOrFail({ id: statementId });
    expect(statement.walletId).toBe(created.body.id);
    expect((await listAccounts(other))[0]).toMatchObject({ type: 'savings', balance: closing });
  });

  it('refuses a statement in another currency', async () => {
    const statementId = await seedStatement(owner, 'EUR');
    const usd = await as(
      owner,
      request(server()).post('/wallets').send({ name: 'Dollars', currency: 'USD' }),
    ).expect(201);

    const res = await as(
      owner,
      request(server()).post(`/wallets/${usd.body.id}/statements`).send({ statementIds: [statementId] }),
    ).expect(400);
    expect(res.body.error.code).toBe('WALLET_STATEMENT_CURRENCY_MISMATCH');
  });

  it('takes the account currency for a statement whose file printed none (#1574)', async () => {
    const statementId = await seedStatement(owner, 'EUR', {
      parsingDetails: { metadataExtracted: { currency: 'EUR', currencyAssumed: true } },
    });
    const usd = await as(
      owner,
      request(server()).post('/wallets').send({ name: 'Dollars guessed', currency: 'USD' }),
    ).expect(201);

    await as(
      owner,
      request(server()).post(`/wallets/${usd.body.id}/statements`).send({ statementIds: [statementId] }),
    ).expect(201, { attached: 1 });

    const statement = await dataSource.getRepository(Statement).findOneByOrFail({ id: statementId });
    expect(statement.currency).toBe('USD');
    expect(statement.parsingDetails?.metadataExtracted?.currency).toBe('USD');
    const held = await dataSource.getRepository(Transaction).find({ where: { statementId } });
    expect(held.map(row => row.currency)).toEqual(['USD', 'USD']);
    expect(held.map(row => Number(row.amount)).sort()).toEqual([spending, income].sort());
  });

  it('keeps the account currency in the details when a currency warning goes too (#1574)', async () => {
    const warning =
      'The statement is in EUR, but its account is in USD: its rows stay in EUR. Move it to an account in EUR, or check the currency the file states';
    const statementId = await seedStatement(owner, 'EUR', {
      parsingDetails: {
        warnings: [warning],
        metadataExtracted: { currency: 'EUR', currencyAssumed: true },
      },
    });
    const usd = await as(
      owner,
      request(server()).post('/wallets').send({ name: 'Dollars warned', currency: 'USD' }),
    ).expect(201);

    await as(
      owner,
      request(server()).post(`/wallets/${usd.body.id}/statements`).send({ statementIds: [statementId] }),
    ).expect(201);

    const statement = await dataSource.getRepository(Statement).findOneByOrFail({ id: statementId });
    expect(statement.parsingDetails?.warnings).toEqual([]);
    expect(statement.parsingDetails?.metadataExtracted).toMatchObject({
      currency: 'USD',
      currencyAssumed: false,
    });
  });

  it('still refuses a guessed currency when its rows are not all in it (#1574)', async () => {
    const statementId = await seedStatement(owner, 'EUR', {
      parsingDetails: { metadataExtracted: { currency: 'EUR', currencyAssumed: true } },
    });
    await dataSource
      .getRepository(Transaction)
      .update({ statementId, transactionDate: new Date('2026-01-20') }, { currency: 'GBP' });
    const usd = await as(
      owner,
      request(server()).post('/wallets').send({ name: 'Dollars mixed', currency: 'USD' }),
    ).expect(201);

    const res = await as(
      owner,
      request(server()).post(`/wallets/${usd.body.id}/statements`).send({ statementIds: [statementId] }),
    ).expect(400);
    expect(res.body.error.code).toBe('WALLET_STATEMENT_CURRENCY_MISMATCH');
    const held = await dataSource.getRepository(Transaction).find({ where: { statementId } });
    expect(held.map(row => row.currency).sort()).toEqual(['EUR', 'GBP']);
  });

  it('keeps a guessed currency on rows a filed return holds (#1574)', async () => {
    const statementId = await seedStatement(owner, 'EUR', {
      parsingDetails: { metadataExtracted: { currency: 'EUR', currencyAssumed: true } },
    });
    await dataSource.query(
      `UPDATE transactions SET tax_locked = true, tax_amount = 0 WHERE statement_id = $1`,
      [statementId],
    );
    const usd = await as(
      owner,
      request(server()).post('/wallets').send({ name: 'Dollars filed', currency: 'USD' }),
    ).expect(201);

    const res = await as(
      owner,
      request(server()).post(`/wallets/${usd.body.id}/statements`).send({ statementIds: [statementId] }),
    ).expect(400);
    expect(res.body.error.code).toBe('WALLET_STATEMENT_CURRENCY_MISMATCH');
  });

  it('books cash taken out of one account into another as a transfer', async () => {
    const checking = await as(
      owner,
      request(server()).post('/wallets').send({ name: 'Everyday 2', currency }),
    ).expect(201);
    const cash = await as(
      owner,
      request(server()).post('/wallets').send({ name: 'Cash', type: 'cash', currency }),
    ).expect(201);
    const statementId = await seedStatement(owner, currency);
    await as(
      owner,
      request(server())
        .post(`/wallets/${checking.body.id}/statements`)
        .send({ statementIds: [statementId] }),
    ).expect(201);
    const withdrawal = await dataSource
      .getRepository(Transaction)
      .findOneByOrFail({ statementId, transactionType: TransactionType.EXPENSE });

    const res = await as(
      owner,
      request(server())
        .post(`/transactions/${withdrawal.id}/transfer-to-account`)
        .send({ walletId: cash.body.id }),
    ).expect(200);
    expect(res.body.createdId).toEqual(expect.any(String));

    const mirror = await dataSource
      .getRepository(Transaction)
      .findOneByOrFail({ id: res.body.createdId });
    expect(mirror).toMatchObject({
      walletId: cash.body.id,
      transactionType: TransactionType.INCOME,
      transferPairId: res.body.transferPairId,
      isVerified: true,
    });
    const accounts = await listAccounts(owner);
    expect(accounts.find(account => account.id === cash.body.id)?.balance).toBe(spending);

    // Both legs are taken now; the other workspace cannot reach either.
    await as(
      owner,
      request(server())
        .post(`/transactions/${withdrawal.id}/transfer-to-account`)
        .send({ walletId: cash.body.id }),
    ).expect(409);
    await as(
      other,
      request(server())
        .post(`/transactions/${withdrawal.id}/transfer-to-account`)
        .send({ walletId: cash.body.id }),
    ).expect(404);
  });

  it('takes the cash back out while the withdrawal it mirrors is in the trash (#2029)', async () => {
    const checking = await as(
      owner,
      request(server()).post('/wallets').send({ name: 'Everyday 3', currency }),
    ).expect(201);
    const cash = await as(
      owner,
      request(server()).post('/wallets').send({ name: 'Cash 2', type: 'cash', currency }),
    ).expect(201);
    const statementId = await seedStatement(owner, currency);
    await as(
      owner,
      request(server())
        .post(`/wallets/${checking.body.id}/statements`)
        .send({ statementIds: [statementId] }),
    ).expect(201);
    const withdrawal = await dataSource
      .getRepository(Transaction)
      .findOneByOrFail({ statementId, transactionType: TransactionType.EXPENSE });
    await as(
      owner,
      request(server())
        .post(`/transactions/${withdrawal.id}/transfer-to-account`)
        .send({ walletId: cash.body.id }),
    ).expect(200);
    const balances = async () => {
      const accounts = await listAccounts(owner);
      const of = (id: string) => accounts.find(account => account.id === id)?.balance;
      return { checking: of(checking.body.id), cash: of(cash.body.id) };
    };
    expect(await balances()).toEqual({ checking: income - spending, cash: spending });

    // Another workspace whose transfer holds the same pair id, as a restored backup keeps it.
    const othersCash = await as(
      other,
      request(server()).post('/wallets').send({ name: 'Cash 3', type: 'cash', currency }),
    ).expect(201);
    const mirror = await dataSource
      .getRepository(Transaction)
      .findOneByOrFail({ walletId: cash.body.id, transferPairSource: TransferPairSource.MIRROR });
    const othersCashRow = await dataSource.getRepository(Transaction).save(
      dataSource.getRepository(Transaction).create({
        ...mirror,
        id: undefined,
        workspaceId: other.workspaceId,
        userId: other.userId,
        walletId: othersCash.body.id,
      }),
    );
    const othersCashBalance = async () =>
      (await listAccounts(other)).find(account => account.id === othersCash.body.id)?.balance;
    expect(await othersCashBalance()).toBe(spending);

    // The withdrawal's statement in the trash: the money never left, so it never reached the cash.
    await as(owner, request(server()).post(`/statements/${statementId}/trash`)).expect(200);
    expect(await balances()).toEqual({ checking: 0, cash: 0 });
    // The raw-SQL and find-options forms of the rule leave the mirror out too.
    const [{ count }] = await dataSource.query(
      `SELECT count(*)::int AS count FROM transactions t WHERE t.wallet_id = $1 AND ${countedSql('t')}`,
      [cash.body.id],
    );
    expect(count).toBe(0);
    expect(
      await dataSource
        .getRepository(Transaction)
        .count({ where: countedWhere({ walletId: cash.body.id }) }),
    ).toBe(0);
    expect(await othersCashBalance()).toBe(spending);
    await dataSource.getRepository(Transaction).delete(othersCashRow.id);

    await as(owner, request(server()).post(`/statements/${statementId}/restore`)).expect(201);
    expect(await balances()).toEqual({ checking: income - spending, cash: spending });

    // With a second upload of the statement standing in for it, the withdrawal still happened.
    await seedCopyOf(owner, statementId);
    await as(owner, request(server()).post(`/statements/${statementId}/trash`)).expect(200);
    expect((await balances()).cash).toBe(spending);
  });

  it('takes the cash back out when the copy that stood in for a trashed upload goes to the trash too (#2029)', async () => {
    const checking = await as(
      owner,
      request(server()).post('/wallets').send({ name: 'Everyday 4', currency }),
    ).expect(201);
    const cash = await as(
      owner,
      request(server()).post('/wallets').send({ name: 'Cash 4', type: 'cash', currency }),
    ).expect(201);
    const rows = dataSource.getRepository(Transaction);
    const firstId = await seedStatement(owner, currency);
    const copyId = await seedStatement(owner, currency);
    for (const copy of await rows.findBy({ statementId: copyId })) {
      const original = await rows.findOneByOrFail({
        statementId: firstId,
        transactionType: copy.transactionType,
      });
      await rows.update(copy.id, { isDuplicate: true, duplicateOfId: original.id, duplicateMatchType: 'exact' });
    }
    await as(
      owner,
      request(server())
        .post(`/wallets/${checking.body.id}/statements`)
        .send({ statementIds: [firstId, copyId] }),
    ).expect(201);
    // The first upload goes to the trash: the copy stands in, and its withdrawal moves to cash.
    await as(owner, request(server()).post(`/statements/${firstId}/trash`)).expect(200);
    const withdrawal = await rows.findOneByOrFail({
      statementId: copyId,
      transactionType: TransactionType.EXPENSE,
    });
    expect(withdrawal.isDuplicate).toBe(false);
    await as(
      owner,
      request(server())
        .post(`/transactions/${withdrawal.id}/transfer-to-account`)
        .send({ walletId: cash.body.id }),
    ).expect(200);
    const cashBalance = async () =>
      (await listAccounts(owner)).find(account => account.id === cash.body.id)?.balance;
    expect(await cashBalance()).toBe(spending);

    // Now the copy goes too: both uploads are in the trash, so no money moved.
    await as(owner, request(server()).post(`/statements/${copyId}/trash`)).expect(200);
    expect(await cashBalance()).toBe(0);
  });

  it('follows a withdrawal that stood in for an earlier upload into the trash (#2029)', async () => {
    const account = await registerAccount(app, emails.copies, 'Member Three');
    const cashId = await openCash(account);
    const cash = async () =>
      (await listAccounts(account)).find(wallet => wallet.id === cashId)?.balance;
    const first = await seedStatement(account, currency);
    const second = await seedCopyOf(account, first);

    // The first upload goes, the second counts in its place, and its withdrawal went to Cash.
    await trash(account, first);
    await moveWithdrawal(account, second, cashId);
    expect(await cash()).toBe(spending);

    // Both uploads in the trash: the withdrawal counts nowhere.
    await trash(account, second);
    expect(await cash()).toBe(0);
    await restore(account, second);
    expect(await cash()).toBe(spending);

    // A third upload stands in next, reached through the first one's row.
    const third = await seedCopyOf(account, second);
    await trash(account, second);
    expect(await cash()).toBe(spending);
    await trash(account, third);
    expect(await cash()).toBe(0);

    // The first upload back on its own: the withdrawal counts there.
    await restore(account, first);
    expect(await cash()).toBe(spending);
  });

  it('keeps the ledger in step with the cash of a trashed withdrawal (#2029)', async () => {
    const account = await registerAccount(app, emails.books, 'Member Four');
    await dataSource
      .getRepository(Workspace)
      .update(account.workspaceId, { ledgerBaseCurrency: currency });
    const cashId = await openCash(account);
    /** Runs the sync as the sweep would (only when it finds work), then reads the cash line. */
    const books = async () => {
      const sync = app.get(LedgerSyncService);
      if ((await sync.workspacesNeedingSync()).includes(account.workspaceId)) {
        await sync.syncWorkspace(account.workspaceId);
      }
      const { body } = await as(account, request(server()).get('/ledger/integrity')).expect(200);
      expect(body).toMatchObject({ upToDate: true, failingTransactions: 0, unbalancedEntries: 0 });
      const { ledgerBalance, statementBalance, difference } = body.cashAccounts.find(
        (line: { name: string }) => line.name === `Cash · ${currency.toUpperCase()}`,
      );
      return { ledgerBalance, statementBalance, difference };
    };
    const inStep = (amount: number) => ({
      ledgerBalance: amount.toFixed(2),
      statementBalance: amount.toFixed(2),
      difference: '0.00',
    });

    const first = await seedStatement(account, currency);
    await moveWithdrawal(account, first, cashId);
    expect(await books()).toEqual(inStep(spending));
    await trash(account, first);
    expect(await books()).toEqual(inStep(0));
    await restore(account, first);
    expect(await books()).toEqual(inStep(spending));

    // With a second upload standing in the cash stays booked; it goes once that is trashed too.
    const second = await seedCopyOf(account, first);
    await trash(account, first);
    expect(await books()).toEqual(inStep(spending));
    await trash(account, second);
    expect(await books()).toEqual(inStep(0));
    await restore(account, second);
    expect(await books()).toEqual(inStep(spending));
  });

  it('books a row in another currency at the rate of its day, and leaves one without a rate out', async () => {
    const travelOpening = 200;
    const day = '2026-10-16';
    const rate = 0.025;
    const spentAbroad = 500;
    // A code no provider knows, so the test never depends on the network.
    const exotic = 'ZZX';
    const travel = await as(
      owner,
      request(server())
        .post('/wallets')
        .send({ name: 'Travel', type: 'savings', currency: 'USD', initialBalance: travelOpening }),
    ).expect(201);
    await as(
      owner,
      request(server())
        .post('/exchange-rates/manual')
        .send({ from: 'UAH', to: 'USD', rate, date: day }),
    ).expect(201);
    const rows = dataSource.getRepository(Transaction);
    const spend = (currency: string, date: string, amount: number) =>
      rows.create({
        workspaceId: owner.workspaceId,
        walletId: travel.body.id,
        transactionDate: new Date(date),
        counterpartyName: 'ACME Pay',
        paymentPurpose: 'Purchase',
        currency,
        transactionType: TransactionType.EXPENSE,
        amount,
        debit: amount,
        credit: null,
        isVerified: true,
      });
    const [abroad, unpriced] = await rows.save([
      spend('UAH', day, spentAbroad),
      spend(exotic, '2026-10-17', 40),
    ]);
    const expected = travelOpening - spentAbroad * rate;

    const item = (await as(owner, request(server()).get(`/wallets/${travel.body.id}`)).expect(200))
      .body;
    // A row without a rate leaves the balance unknown, never the smaller sum.
    expect(item.balance).toBeNull();
    expect(item.unconvertedCurrencies).toEqual([exotic]);

    const series = (
      await as(owner, request(server()).get(`/wallets/${travel.body.id}/series`)).expect(200)
    ).body;
    // The series stops before the day of the row without a rate.
    expect(series).toEqual([{ date: day, balance: expected }]);

    const page = (
      await as(
        owner,
        request(server()).get(`/transactions?walletId=${travel.body.id}&running_balance=1`),
      ).expect(200)
    ).body;
    const running = Object.fromEntries(
      page.data.map((row: { id: string; runningBalance: string | null }) => [
        row.id,
        row.runningBalance,
      ]),
    );
    expect(running[abroad.id]).toBe(expected.toFixed(2));
    expect(running[unpriced.id]).toBeNull();

    // Every screen agrees: the account's unknown balance makes each total a dash naming the code.
    const get = async (path: string) => (await as(owner, request(server()).get(path)).expect(200)).body;
    const summary = await get('/wallets/summary');
    expect(summary.assets).toBeNull();
    expect(summary.unconverted.map((row: { currency: string }) => row.currency)).toContain(exotic);
    const worth = await get('/reports/net-worth');
    expect(worth.current).toBeNull();
    expect(worth.missingRates).toContain(exotic);
    const sheet = await get('/reports/balance/sheet');
    expect(sheet.assets.total).toBeNull();
    expect(sheet.missingRates).toContain(exotic);
    const home = await get('/dashboard');
    expect(home.snapshot.totalBalance).toBeNull();
    expect([...(home.snapshot.missingRates ?? []), ...(home.snapshot.notCountedRates ?? [])]).toContain(
      exotic,
    );

    // Commitments start from the spendable accounts only: this is a savings account, so it is not in them.
    // Recovery: a rate on the day of the row brings the balance back.
    await as(
      owner,
      request(server())
        .post('/exchange-rates/manual')
        .send({ from: exotic, to: 'USD', rate: 1, date: '2026-10-17' }),
    ).expect(201);
    const after = (await as(owner, request(server()).get(`/wallets/${travel.body.id}`)).expect(200))
      .body;
    expect(after.balance).toBe(expected - 40);
    expect(after.unconvertedCurrencies).toEqual([]);
  });

  it('an everyday account with a past row that had no rate that day makes every total unknown, though the rate exists today', async () => {
    const pastDay = '2026-10-10';
    const code = 'ZZY';
    const account = await as(
      owner,
      request(server())
        .post('/wallets')
        .send({ name: 'Daily', type: 'checking', currency: 'USD', initialBalance: 300 }),
    ).expect(201);
    // Only today has a rate: the row's own day has none.
    await as(
      owner,
      request(server())
        .post('/exchange-rates/manual')
        .send({ from: code, to: 'USD', rate: 2, date: new Date().toISOString().slice(0, 10) }),
    ).expect(201);
    await dataSource.getRepository(Transaction).save(
      dataSource.getRepository(Transaction).create({
        workspaceId: owner.workspaceId,
        walletId: account.body.id,
        transactionDate: new Date(pastDay),
        counterpartyName: 'ACME Pay',
        paymentPurpose: 'Purchase',
        currency: code,
        transactionType: TransactionType.EXPENSE,
        amount: 40,
        debit: 40,
        credit: null,
        isVerified: true,
      }),
    );
    const get = async (path: string) =>
      (await as(owner, request(server()).get(path)).expect(200)).body;

    expect((await get(`/wallets/${account.body.id}`)).balance).toBeNull();
    expect((await get('/wallets/summary')).assets).toBeNull();
    expect((await get('/dashboard')).snapshot.totalBalance).toBeNull();
    const commitments = await get('/dashboard/commitments?days=30');
    expect(commitments.openingBalance).toBeNull();
    expect(commitments.missingRates).toContain(code);
    expect((await get('/forecast?days=30')).missingRates).toContain(code);
    expect((await get('/forecast/paychecks')).periods).toEqual([]);
    // The same plan from the account picked by hand, and the account named with no balance.
    const picked = await get(`/forecast/paychecks?walletIds=${account.body.id}`);
    expect(picked.periods).toEqual([]);
    const pickedAccount = picked.accounts.find((item: { id: string }) => item.id === account.body.id);
    expect(pickedAccount.balance).toBeNull();
    expect(pickedAccount.unconvertedCurrencies).toEqual([code]);
    // The month's daily balances stop at the first row with no rate.
    const days = await get(`/wallets/balance-days?month=${pastDay.slice(0, 7)}`);
    const dayOf = (date: string) => days.days.find((item: { date: string }) => item.date === date);
    expect(dayOf(pastDay).balances[account.body.id]).toBeNull();
    // A balance check cannot match or name a smaller figure.
    const check = await as(
      owner,
      request(server())
        .post(`/wallets/${account.body.id}/balance-check`)
        .send({ balance: 220, date: new Date().toISOString().slice(0, 10) }),
    ).expect(200);
    expect(check.body.ourBalance).toBeNull();
    expect(check.body.matches).toBe(false);

    // Recovery: a rate on the row's own day brings every figure back.
    await as(
      owner,
      request(server())
        .post('/exchange-rates/manual')
        .send({ from: code, to: 'USD', rate: 2, date: pastDay }),
    ).expect(201);
    expect((await get(`/wallets/${account.body.id}`)).balance).toBe(300 - 80);
    expect((await get('/dashboard/commitments?days=30')).openingBalance).not.toBeNull();
  });

  it('counts a card as a debt in net worth and starts the forecast from the accounts', async () => {
    const othersCurrency: string = (
      await as(other, request(server()).get('/wallets/summary')).expect(200)
    ).body.currency;
    const before = (await as(other, request(server()).get('/reports/net-worth')).expect(200)).body;
    const owed = 120;
    await as(
      other,
      request(server())
        .post('/wallets')
        .send({ name: 'ACME Card', type: 'credit_card', currency: othersCurrency, initialBalance: -owed }),
    ).expect(201);

    const after = (await as(other, request(server()).get('/reports/net-worth')).expect(200)).body;
    expect(after.currency).toBe(othersCurrency);
    expect(after.liabilitiesTotal).toBe(before.liabilitiesTotal + owed);
    expect(after.current).toBeCloseTo(before.current - owed, 2);

    // The savings account from the earlier test is not spendable; the card's debt is.
    const commitments = (
      await as(other, request(server()).get('/dashboard/commitments')).expect(200)
    ).body;
    expect(commitments.openingBalance).toBe(-owed);
  });

  it('says how far each bank account reaches, and a bank no account holds by its last four characters', async () => {
    const reader = await registerAccount(app, emails.coverage, 'Member Three');
    const coverage = async (account: E2eAccount) =>
      (await as(account, request(server()).get('/wallets/coverage')).expect(200)).body.rows as Array<
        Record<string, any>
      >;
    const everyday = await as(
      reader,
      request(server()).post('/wallets').send({ name: 'Everyday Account', currency }),
    ).expect(201);
    await as(
      reader,
      request(server()).post('/wallets').send({ name: 'Cash', type: 'cash', currency }),
    ).expect(201);
    const attached = await seedStatement(reader, currency, { accountNumber: null });
    await as(
      reader,
      request(server())
        .post(`/wallets/${everyday.body.id}/statements`)
        .send({ statementIds: [attached] }),
    ).expect(201);
    const unheld = await seedStatement(reader, currency, {
      statementDateTo: new Date('2026-02-28'),
      accountNumber: 'DE00 0000 0000 0000 0042',
    });
    // One row of it still waits in Review; the two seeded with it are confirmed.
    await dataSource.getRepository(Transaction).save(
      dataSource.getRepository(Transaction).create({
        workspaceId: reader.workspaceId,
        statementId: unheld,
        transactionDate: new Date('2026-02-10'),
        counterpartyName: 'ACME Store',
        paymentPurpose: 'Purchase',
        currency,
        transactionType: TransactionType.EXPENSE,
        amount: 5,
        debit: 5,
        isVerified: false,
      }),
    );
    await seedStatement(reader, currency, {
      fileName: 'manual-expense-1.csv',
      accountNumber: 'DE00 0000 0000 0000 0099',
    });
    // A converted table no account holds is no bank's statement.
    await seedStatement(reader, currency, {
      fileName: 'table-1.csv',
      accountNumber: null,
      balanceEnd: null,
      parsingDetails: { detectedBy: 'custom-table-conversion' },
    });

    const rows = await coverage(reader);

    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      kind: 'account',
      walletId: everyday.body.id,
      name: 'Everyday Account',
      dataTo: '2026-01-31',
      pendingReview: 0,
    });
    expect(rows[1]).toMatchObject({
      kind: 'bank',
      walletId: null,
      accountTail: '0042',
      dataTo: '2026-02-28',
      pendingReview: 1,
    });
    expect(JSON.stringify(rows)).not.toContain(accountNumber);
    expect(JSON.stringify(rows)).not.toContain('0099');

    const othersRows = await coverage(other);
    expect(othersRows.map(row => row.walletId)).not.toContain(everyday.body.id);
    expect(othersRows.map(row => row.accountTail)).not.toContain('0042');
  });

  it('draws each everyday account day by day through a month, in its own workspace only', async () => {
    const balances = await registerAccount(app, emails.balances, 'Member Three');
    const days = async (account: E2eAccount, month: string) =>
      (await as(account, request(server()).get(`/wallets/balance-days?month=${month}`)).expect(200))
        .body;
    const everyday = await as(
      balances,
      request(server()).post('/wallets').send({ name: 'Everyday Account', currency, initialBalance: opening }),
    ).expect(201);
    await as(
      balances,
      request(server()).post('/wallets').send({ name: 'Savings Pot', type: 'savings', currency }),
    ).expect(201);
    const statementId = await seedStatement(balances, currency);
    await as(
      balances,
      request(server())
        .post(`/wallets/${everyday.body.id}/statements`)
        .send({ statementIds: [statementId] }),
    ).expect(201);

    const january = await days(balances, '2026-01');
    expect(january.currency).toBe(currency);
    expect(january.accounts.map((account: { id: string }) => account.id)).toEqual([everyday.body.id]);
    expect(january.days).toHaveLength(31);
    const on = (date: string) =>
      january.days.find((day: { date: string }) => day.date === date).balances[everyday.body.id];
    expect(on('2026-01-09')).toBe(opening);
    expect(on('2026-01-10')).toBe(opening + income);
    expect(on('2026-01-31')).toBe(closing);

    expect((await days(other, '2026-01')).accounts.map((account: { id: string }) => account.id))
      .not.toContain(everyday.body.id);
    await as(balances, request(server()).get('/wallets/balance-days?month=2026-13')).expect(400);
  });

  it('keeps accounts and statements inside their workspace', async () => {
    const [ownersAccount] = await listAccounts(owner);
    const ownersStatement = await seedStatement(owner, currency);
    const [othersAccount] = await listAccounts(other);

    await as(other, request(server()).get(`/wallets/${ownersAccount.id}`)).expect(404);
    await as(other, request(server()).get(`/wallets/${ownersAccount.id}/series`)).expect(404);
    await as(
      other,
      request(server())
        .post(`/wallets/${othersAccount.id}/statements`)
        .send({ statementIds: [ownersStatement] }),
    ).expect(404);
    await as(
      other,
      request(server())
        .post(`/wallets/${ownersAccount.id}/statements`)
        .send({ statementIds: [ownersStatement] }),
    ).expect(404);

    const statement = await dataSource
      .getRepository(Statement)
      .findOneByOrFail({ id: ownersStatement });
    expect(statement.walletId).toBeNull();
    const unlinkedForOther = (
      await as(other, request(server()).get('/wallets/unlinked-statements')).expect(200)
    ).body as Array<{ id: string }>;
    expect(unlinkedForOther.map(row => row.id)).not.toContain(ownersStatement);
  });

  it('suggests the account earlier statements of the same export went to', async () => {
    const exporter = await registerAccount(app, emails.exporter, 'Member Three');
    const exporterCurrency = (
      await as(exporter, request(server()).get('/wallets/summary')).expect(200)
    ).body.currency;
    const export1 = {
      accountNumber: 'Unknown',
      parsingDetails: { metadataExtracted: { institution: 'ACME Bank' } },
    } as Partial<Statement>;
    const export2 = {
      accountNumber: 'Unknown',
      parsingDetails: { metadataExtracted: { normalizedHeader: 'date amount memo' } },
    } as Partial<Statement>;
    const suggestionOf = async (id: string) =>
      (
        (await as(exporter, request(server()).get('/wallets/unlinked-statements')).expect(200))
          .body as Array<{ id: string; suggestedWalletId: string | null }>
      ).find(row => row.id === id)?.suggestedWalletId;

    const walletId: string = (
      await as(
        exporter,
        request(server()).post('/wallets').send({ name: 'Online', type: 'checking' }),
      ).expect(201)
    ).body.id;
    const first = await seedStatement(exporter, exporterCurrency, export1);
    expect(await suggestionOf(first)).toBeNull();
    await as(
      exporter,
      request(server())
        .post(`/wallets/${walletId}/statements`)
        .send({ statementIds: [first] }),
    ).expect(201);

    const next = await seedStatement(exporter, exporterCurrency, export1);
    const unrelated = await seedStatement(exporter, exporterCurrency, export2);
    expect(await suggestionOf(next)).toBe(walletId);
    expect(await suggestionOf(unrelated)).toBeNull();

    await as(exporter, request(server()).delete(`/wallets/${walletId}/statements/${first}`)).expect(
      200,
    );
    expect(await suggestionOf(next)).toBeNull();
  });

  it('imports a sheet into the chosen account, and the next one with its header by itself', async () => {
    const importer = await registerAccount(app, emails.importer, 'Member Four');
    const sheetCurrency = (
      await as(importer, request(server()).get('/wallets/summary')).expect(200)
    ).body.currency;
    const walletId: string = (
      await as(
        importer,
        request(server())
          .post('/wallets')
          .send({ name: 'Online', type: 'checking', currency: sheetCurrency }),
      ).expect(201)
    ).body.id;
    const headers = ['Date', 'Merchant', 'Amount'];
    const importSheet = async (rows: string[][], walletOption?: string) =>
      (
        await as(
          importer,
          request(server())
            .post('/entity-imports')
            .send({
              target: 'transactions',
              mapping: { date: 0, merchant: 1, amount: 2 },
              rows,
              headers,
              fileName: 'export.csv',
              options: { currency: sheetCurrency, categorize: false, walletId: walletOption },
            }),
        ).expect(201)
      ).body.rows.map((row: { id: string }) => row.id) as string[];
    const walletOfRows = async (ids: string[]) =>
      (
        await dataSource.getRepository(Transaction).find({
          where: ids.map(id => ({ id })),
          relations: { statement: true },
        })
      ).map(row => [row.walletId, row.statement?.walletId]);

    const first = await importSheet([['2026-09-01', 'Corner Cafe', '-4.50']], walletId);
    expect(await walletOfRows(first)).toEqual([[walletId, walletId]]);

    const next = await importSheet([['2026-10-01', 'Corner Cafe', '-5.00']]);
    expect(await walletOfRows(next)).toEqual([[walletId, walletId]]);
  });
});
