import { randomUUID } from 'node:crypto';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { BudgetsService } from '../../src/modules/budgets/budgets.service';
import { Receipt, ReceiptSource, ReceiptStatus } from '../../src/entities/receipt.entity';
import { BankName, FileType, Statement, StatementStatus } from '../../src/entities/statement.entity';
import { Transaction, TransactionType } from '../../src/entities/transaction.entity';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/** Rows confirmed in Review start counting: budgets, subscriptions and bills hear of them. */
describe('Review approval follow-ups (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const email = `review-follow-${stamp}@example.com`;
  let owner: E2eAccount;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();
  const today = () => new Date().toISOString().slice(0, 10);
  const until = async (check: () => Promise<boolean>) => {
    for (let i = 0; i < 40 && !(await check()); i++) await new Promise(r => setTimeout(r, 50));
  };

  /** A budget of 10 USD on a parent category, and a child category under it. */
  async function budgetWithChild(name: string) {
    const parent = await as(request(server()).post('/categories'))
      .send({ name: `${name} ${stamp}`, type: 'expense' })
      .expect(201);
    const child = await as(request(server()).post('/categories'))
      .send({ name: `${name} child ${stamp}`, type: 'expense', parentId: parent.body.id })
      .expect(201);
    const budget = await as(request(server()).post('/budgets'))
      .send({ name, categoryId: parent.body.id, limitAmount: 10, periodType: 'monthly', currency: 'USD' })
      .expect(201);
    return { childId: child.body.id as string, budgetId: budget.body.id as string };
  }
  const expense = (categoryId: string, merchant: string, date = today()) =>
    as(request(server()).post('/statements/manual-expense'))
      .field('amount', '25')
      .field('currency', 'USD')
      .field('merchant', merchant)
      .field('categoryId', categoryId)
      .field('date', date)
      .expect(201);
  /** A row booked by hand, put back to waiting in Review. */
  async function waitingRow(categoryId: string, merchant: string, date = today()) {
    const created = await expense(categoryId, merchant, date);
    const [row] = await dataSource.query('SELECT id FROM transactions WHERE statement_id = $1', [created.body.id]);
    await dataSource.query('UPDATE transactions SET is_verified = false WHERE id = $1', [row.id]);
    return row.id as string;
  }
  /** The 15th of last month, and the first and last day of that month. */
  const lastMonth = () => {
    const now = new Date();
    const day = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return {
      mid: day(new Date(now.getFullYear(), now.getMonth() - 1, 15)),
      start: day(new Date(now.getFullYear(), now.getMonth() - 1, 1)),
      end: day(new Date(now.getFullYear(), now.getMonth(), 0)),
    };
  };
  const alerted = async (budgetId: string) =>
    (await dataSource.query('SELECT alert_at_100_sent FROM budgets WHERE id = $1', [budgetId]))[0]
      .alert_at_100_sent as boolean;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, email, 'Review Owner');
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('warns the budget up the tree for a spend in a subcategory', async () => {
    const { childId, budgetId } = await budgetWithChild('Hobbies');

    await expense(childId, 'ACME Store - Paints');

    await until(() => alerted(budgetId));
    expect(await alerted(budgetId)).toBe(true);
  });

  it('announces rows approved in Review, and their budget warns then', async () => {
    const { childId, budgetId } = await budgetWithChild('Garden');
    const created = await expense(childId, 'ACME Store - Seeds');
    const [row] = await dataSource.query('SELECT id FROM transactions WHERE statement_id = $1', [created.body.id]);
    // Waiting in Review: it counts nowhere yet, and no alert went out for it.
    await dataSource.query('UPDATE transactions SET is_verified = false WHERE id = $1', [row.id]);
    await dataSource.query('UPDATE budgets SET alert_at_100_sent = false WHERE id = $1', [budgetId]);
    const posted = vi.fn();
    app.get(EventEmitter2).on('transactions.posted', posted);

    await as(request(server()).post('/review-inbox/transactions/approve')).send({ ids: [row.id] }).expect(200);

    expect(posted).toHaveBeenCalledWith(expect.objectContaining({ transactionIds: [row.id] }));
    await until(() => alerted(budgetId));
    expect(await alerted(budgetId)).toBe(true);
  });

  it('sends one "exceeded" for two approvals at once, and no "80%" after it', async () => {
    const { childId, budgetId } = await budgetWithChild('Kitchen');
    const ids: string[] = [];
    for (const merchant of ['ACME Store - Pan', 'ACME Store - Knife']) {
      const created = await expense(childId, merchant);
      const [row] = await dataSource.query('SELECT id FROM transactions WHERE statement_id = $1', [created.body.id]);
      ids.push(row.id);
    }
    // Each row booked above still has a budget check running; one that outlives the reset warns at 80%.
    await new Promise(r => setTimeout(r, 1000));
    await dataSource.query('UPDATE transactions SET is_verified = false WHERE id = ANY($1::uuid[])', [ids]);
    await dataSource.query(
      'UPDATE budgets SET alert_at_100_sent = false, alert_at_80_sent = false WHERE id = $1',
      [budgetId],
    );
    await dataSource.query("DELETE FROM notifications WHERE entity_id = $1", [budgetId]);

    await Promise.all(
      ids.map(id => as(request(server()).post('/review-inbox/transactions/approve')).send({ ids: [id] }).expect(200)),
    );
    await until(() => alerted(budgetId));
    await new Promise(r => setTimeout(r, 300));

    const sent = await dataSource.query(
      'SELECT type, count(*)::int AS n FROM notifications WHERE entity_id = $1 GROUP BY type ORDER BY type',
      [budgetId],
    );
    expect(sent).toEqual([{ type: 'budget.exceeded', n: 1 }]);
  });

  it("warns once about last month's overspend when its rows are approved this month", async () => {
    const { childId, budgetId } = await budgetWithChild('Hardware');
    // The budget was there last month already.
    await dataSource.query(
      "UPDATE budgets SET created_at = now() - interval '3 months' WHERE id = $1",
      [budgetId],
    );
    const month = lastMonth();
    const first = await waitingRow(childId, 'ACME Store - Hammer', month.mid);
    const second = await waitingRow(childId, 'ACME Store - Saw', month.mid);
    const pastAlerts = () =>
      dataSource.query(
        "SELECT meta->'periodStarts' AS starts FROM notifications WHERE entity_id = $1 AND type = 'budget.exceeded'",
        [budgetId],
      );

    await as(request(server()).post('/review-inbox/transactions/approve')).send({ ids: [first] }).expect(200);
    await until(async () => (await pastAlerts()).length > 0);
    await as(request(server()).post('/review-inbox/transactions/approve')).send({ ids: [second] }).expect(200);
    await new Promise(r => setTimeout(r, 300));

    expect(await pastAlerts()).toEqual([{ starts: [month.start] }]);
    // This month has nothing of it: its own alert is still to come.
    expect(await alerted(budgetId)).toBe(false);
  });

  it('announces a row confirmed by an edit, and rows confirmed by a bulk edit once', async () => {
    const { childId } = await budgetWithChild('Office');
    const one = await waitingRow(childId, 'ACME Store - Paper');
    const two = await waitingRow(childId, 'ACME Store - Pens');
    const three = await waitingRow(childId, 'ACME Store - Ink');
    const posted = vi.fn();
    app.get(EventEmitter2).on('transactions.posted', posted);

    await as(request(server()).put(`/transactions/${one}`)).send({ isVerified: true }).expect(200);
    await as(request(server()).post('/transactions/bulk-update'))
      .send({ ids: [two, three], updates: { isVerified: true } })
      .expect(200);

    expect(posted.mock.calls.map(([event]) => event.transactionIds)).toEqual([[one], [two, three]]);
  });

  /** A bank row of 60 EUR, the scan of its receipt as its own row, and the receipt matched to the bank row. */
  async function scanOfBankRow(categoryId: string, bankConfirmed: boolean) {
    const statement = (fields: Partial<Statement>) =>
      dataSource.getRepository(Statement).save({
        userId: owner.userId,
        workspaceId: owner.workspaceId,
        fileName: 'doc.pdf',
        filePath: `/tmp/${randomUUID()}.pdf`,
        fileType: FileType.PDF,
        fileSize: 1,
        fileHash: randomUUID(),
        bankName: BankName.OTHER,
        status: StatementStatus.COMPLETED,
        currency: 'EUR',
        ...fields,
      });
    const row = (statementId: string, isVerified: boolean) =>
      dataSource.getRepository(Transaction).save({
        workspaceId: owner.workspaceId,
        statementId,
        categoryId,
        transactionDate: new Date(today()),
        counterpartyName: 'ACME Store',
        paymentPurpose: 'ACME Store',
        currency: 'EUR',
        transactionType: TransactionType.EXPENSE,
        amount: 60,
        debit: 60,
        credit: null,
        isVerified,
      });
    const bank = await row((await statement({ fileName: 'bank.pdf' })).id, bankConfirmed);
    const scanStatement = await statement({
      fileName: 'scan.jpg',
      parsingDetails: { detectedBy: 'receipt-scan' } as Statement['parsingDetails'],
    });
    const scan = await row(scanStatement.id, false);
    await dataSource.getRepository(Receipt).save({
      userId: owner.userId,
      workspaceId: owner.workspaceId,
      source: ReceiptSource.SCAN,
      subject: 'scan.jpg',
      sender: 'member-1@example.com',
      receivedAt: new Date(),
      status: ReceiptStatus.DRAFT,
      statementId: scanStatement.id,
      metadata: { transactionMatch: { transactionIds: [bank.id] } } as Receipt['metadata'],
      parsedData: { amount: 60, currency: 'EUR', vendor: 'ACME Store' },
    });
    return { bank: bank.id, scan: scan.id };
  }

  /** A 100 EUR monthly budget on a category of its own. */
  async function euroBudget(name: string) {
    const category = await as(request(server()).post('/categories'))
      .send({ name: `${name} ${stamp}`, type: 'expense' })
      .expect(201);
    const budget = await as(request(server()).post('/budgets'))
      .send({ name, categoryId: category.body.id, limitAmount: 100, periodType: 'monthly', currency: 'EUR' })
      .expect(201);
    return { categoryId: category.body.id as string, budgetId: budget.body.id as string };
  }

  // The scan's row turned the bank row's duplicate after being announced: for a
  // moment the one payment of 60 counted twice, 120 of 100, and every member
  // was told the budget was exceeded (#663 review).
  it('raises no alert when a scan matched to a bank row that already counted is approved', async () => {
    const posted: string[][] = [];
    app.get(EventEmitter2).on('transactions.posted', (event: { transactionIds: string[] }) =>
      posted.push(event.transactionIds),
    );
    for (const run of [1, 2, 3, 4]) {
      const { categoryId, budgetId } = await euroBudget(`Stationery ${run}`);
      const { scan } = await scanOfBankRow(categoryId, true);
      posted.length = 0;

      await as(request(server()).post('/review-inbox/transactions/approve')).send({ ids: [scan] }).expect(200);
      await new Promise(r => setTimeout(r, 400));

      const [sent] = await dataSource.query(
        'SELECT count(*)::int AS n FROM notifications WHERE entity_id = $1',
        [budgetId],
      );
      expect({ run, alerts: sent.n, flag: await alerted(budgetId), posted }).toEqual({
        run,
        alerts: 0,
        flag: false,
        posted: [],
      });
    }
  });

  it('announces the bank row a scan confirmed, and not the scan', async () => {
    const { categoryId } = await euroBudget('Stationery waiting');
    const { bank, scan } = await scanOfBankRow(categoryId, false);
    const posted = vi.fn();
    app.get(EventEmitter2).on('transactions.posted', posted);

    await as(request(server()).post('/review-inbox/transactions/approve')).send({ ids: [scan] }).expect(200);

    expect(posted.mock.calls.map(([event]) => event.transactionIds)).toEqual([[bank]]);
  });

  // Several backends: no lock in one process can keep them from both telling
  // last month. The claim in the database does (#663 risk re-check).
  it('tells a past month once when checks run at once on separate connections', async () => {
    const { childId, budgetId } = await budgetWithChild('Paper');
    const ids: string[] = [];
    for (const merchant of ['ACME Store - Ream', 'ACME Store - Folder', 'ACME Store - Stapler']) {
      ids.push(await waitingRow(childId, merchant, lastMonth().mid));
    }
    // Entering them checked only this month (the budget did not exist last month yet).
    await new Promise(r => setTimeout(r, 300));
    await dataSource.query('UPDATE transactions SET is_verified = true WHERE id = ANY($1::uuid[])', [ids]);
    await dataSource.query(
      "UPDATE budgets SET created_at = now() - interval '3 months' WHERE id = $1",
      [budgetId],
    );
    expect(
      await dataSource.query("SELECT 1 FROM notifications WHERE entity_id = $1 AND meta ? 'periodStarts'", [budgetId]),
    ).toEqual([]);
    const budgets = app.get(BudgetsService);

    await Promise.all(
      [...ids, ...ids].map(id => budgets.checkAlertsForRows(owner.workspaceId, [id])),
    );

    const notices = await dataSource.query(
      "SELECT meta->'periodStarts' AS starts FROM notifications WHERE entity_id = $1 AND type = 'budget.exceeded'",
      [budgetId],
    );
    expect(notices).toEqual([{ starts: [lastMonth().start] }]);
    const [claims] = await dataSource.query(
      'SELECT count(*)::int AS n FROM budget_period_alerts WHERE budget_id = $1',
      [budgetId],
    );
    expect(claims.n).toBe(1);
  });
});
