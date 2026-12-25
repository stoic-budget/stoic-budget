/**
 * Integration test — one rule for income and spending, against a real Postgres.
 *
 * Every figure of money in and out (dashboard, reports, forecast, budgets) must
 * count the same rows: confirmed ones of this workspace, from a statement or not
 * (a cash payment, an approved receipt), never a duplicate, a row on a trashed or
 * failed statement, or a transfer between own accounts. Interest split off a loan
 * payment counts only while its payment does. A crypto row counts only
 * when it settles a bill or a receivable, or when the person counts it and it is
 * no transfer leg: a swap or a move between own wallets is not money earned or
 * spent. Seeding one set of rows and asking each service is
 * the only way to see that they agree; the decisions are made in SQL.
 */
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Test } from '@nestjs/testing';
import { Client } from 'pg';
import { DataSource, type Repository } from 'typeorm';
import {
  countedSql,
  countedWhere,
  onlyFlows,
} from '../../src/common/utils/counted-transactions.util';

import * as entityIndex from '../../src/entities';
import {
  BankName,
  Budget,
  Category,
  CategoryType,
  CryptoWallet,
  FileType,
  Payable,
  PayableDirection,
  PayablePayment,
  PayableStatus,
  Statement,
  StatementStatus,
  Subscription,
  SubscriptionCharge,
  SubscriptionChargeMatchStatus,
  SubscriptionFrequency,
  SubscriptionStatus,
  Transaction,
  TransactionType,
  TransferPairSource,
  User,
  Wallet,
  Workspace,
} from '../../src/entities';
import { AuditService } from '../../src/modules/audit/audit.service';
import { BalanceService } from '../../src/modules/balance/balance.service';
import { BudgetWithinLimitService } from '../../src/modules/budgets/budget-within-limit.service';
import { BudgetsService } from '../../src/modules/budgets/budgets.service';
import { DashboardService } from '../../src/modules/dashboard/dashboard.service';
import { ExchangeRatesService } from '../../src/modules/exchange-rates/exchange-rates.service';
import { ForecastService } from '../../src/modules/forecast/forecast.service';
import { subscriptionChargesInHistory } from '../../src/modules/forecast/forecast-subscriptions';
import { GoalsService } from '../../src/modules/goals/goals.service';
import { NotificationsService } from '../../src/modules/notifications/notifications.service';
import { CashFlowMapService } from '../../src/modules/reports/cash-flow-map.service';
import { CustomTablesReport } from '../../src/modules/reports/custom-tables-report.report';
import { CustomTablesDrillDownReport } from '../../src/modules/reports/custom-tables-drilldown.report';
import { CustomTablesSummaryReport } from '../../src/modules/reports/custom-tables-summary.report';
import { CustomReportGenerator } from '../../src/modules/reports/custom-report.report';
import { DailyReportGenerator } from '../../src/modules/reports/daily-report.report';
import { MonthlyReportGenerator } from '../../src/modules/reports/monthly-report.report';
import { ReportHistoryService } from '../../src/modules/reports/report-history.service';
import { ReportTemplateGenerator } from '../../src/modules/reports/report-templates.report';
import { ReportsService } from '../../src/modules/reports/reports.service';
import { SpendOverTimeReport } from '../../src/modules/reports/spend-over-time.report';
import { StatementsSummaryReport } from '../../src/modules/reports/statements-summary.report';
import { TemplateReportRowsLoader } from '../../src/modules/reports/template-report-rows.loader';
import { TopCategoriesReport } from '../../src/modules/reports/top-categories.report';
import { WorkspaceExportReport } from '../../src/modules/reports/workspace-export.report';
import { SpendFlowService } from '../../src/modules/reports/spend-flow.service';
import { SubscriptionsService } from '../../src/modules/subscriptions/subscriptions.service';
import { TaxReserveService } from '../../src/modules/tax/tax-reserve.service';
import { WorkspaceCurrencyService } from '../../src/modules/workspaces/workspace-currency.service';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_counted_flows_${process.pid}`;

function scratchUrl(database: string): string {
  const url = new URL(BASE_URL);
  url.pathname = `/${database}`;
  return url.toString();
}

const ENTITIES = Object.values(entityIndex).filter(
  (value): value is Function => typeof value === 'function',
);

/** Loaded through Vite: TypeORM's glob loader would bypass the test transform. */
function loadMigrations(): Function[] {
  const modules = import.meta.glob<Record<string, unknown>>('../../src/migrations/*.ts', {
    eager: true,
  });
  return Object.keys(modules)
    .sort()
    .flatMap(file =>
      Object.values(modules[file]).filter(
        (value): value is Function => typeof value === 'function',
      ),
    );
}

const pad = (value: number) => String(value).padStart(2, '0');
const isoDay = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

// Every row sits in the middle of last month: inside a month report, and inside
// the forecast's history, which reads whole months before this one.
const now = new Date();
const MONTH_START = new Date(now.getFullYear(), now.getMonth() - 1, 1);
const MONTH_END = new Date(now.getFullYear(), now.getMonth(), 0);
const DAY = isoDay(new Date(now.getFullYear(), now.getMonth() - 1, 15));

/** What the seeded rows must add up to, wherever they are summed. */
const INCOME = 1000 + 150 + 40;
const EXPENSE = 200 + 60 + 7 + 30 + 3;

describe('one rule for income and spending (real Postgres)', () => {
  vi.setConfig({ testTimeout: 180_000 });

  let dataSource: DataSource;
  let txRepo: Repository<Transaction>;
  let workspaceId: string;
  let userId: string;
  let groceriesId: string;
  let salaryId: string;
  let dashboard: DashboardService;
  let cashFlowMap: CashFlowMapService;
  let reports: ReportsService;
  let spendFlow: SpendFlowService;
  let forecast: ForecastService;
  let budgets: BudgetsService;
  /** Rows a subscription's charges link to: one counted, the rest not. */
  let linkedRows: { counted: string; notCounted: string[] };

  const statement = async (status: StatementStatus, deletedAt: Date | null = null) =>
    (
      await dataSource.getRepository(Statement).save(
        dataSource.getRepository(Statement).create({
          userId,
          workspaceId,
          fileName: `${status}.pdf`,
          filePath: `/tmp/${randomUUID()}.pdf`,
          fileType: FileType.PDF,
          fileSize: 1,
          fileHash: randomUUID(),
          bankName: BankName.OTHER,
          status,
          accountNumber: 'DE00 1',
          currency: 'EUR',
          deletedAt,
        }),
      )
    ).id;

  const row = (fields: Partial<Transaction>) =>
    txRepo.save(
      txRepo.create({
        workspaceId,
        transactionDate: new Date(DAY),
        counterpartyName: 'Someone',
        paymentPurpose: 'Payment',
        currency: 'EUR',
        transactionType: TransactionType.EXPENSE,
        isVerified: true,
        ...fields,
      }),
    );

  const income = (amount: number, fields: Partial<Transaction> = {}) =>
    row({
      transactionType: TransactionType.INCOME,
      amount,
      credit: amount,
      debit: null,
      categoryId: salaryId,
      ...fields,
    });
  const expense = (amount: number, fields: Partial<Transaction> = {}) =>
    row({ amount, debit: amount, credit: null, categoryId: groceriesId, ...fields });

  beforeAll(async () => {
    const admin = new Client({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.query(`CREATE DATABASE ${SCRATCH_DB}`);
    await admin.end();

    dataSource = new DataSource({
      type: 'postgres',
      url: scratchUrl(SCRATCH_DB),
      entities: ENTITIES,
      migrations: loadMigrations(),
      synchronize: false,
      logging: false,
    });
    await dataSource.initialize();
    await dataSource.runMigrations();

    // One currency throughout, so nothing here depends on a rate.
    const rates = {
      getRate: vi.fn(async () => 1),
      getRateOrNull: vi.fn(async () => 1),
      convert: vi.fn(async (amount: number) => amount),
      coverageForWorkspace: vi.fn(async () => []),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        DashboardService,
        CashFlowMapService,
        ReportsService,
        TopCategoriesReport,
        TemplateReportRowsLoader,
        SpendFlowService,
        ForecastService,
        BudgetsService,
        BudgetWithinLimitService,
        WorkspaceCurrencyService,
        { provide: ExchangeRatesService, useValue: rates },
        { provide: GoalsService, useValue: { findAll: vi.fn(async () => []) } },
        {
          provide: SubscriptionsService,
          useValue: { getSummary: vi.fn(async () => ({ totalMonthlyCost: 0 })) },
        },
        { provide: TaxReserveService, useValue: { getReserve: vi.fn(async () => null) } },
        { provide: BalanceService, useValue: {} },
        // Template reports this suite does not read.
        { provide: ReportTemplateGenerator, useValue: {} },
        // Custom-table reports read their own tables, not transactions.
        { provide: CustomTablesSummaryReport, useValue: {} },
        { provide: CustomTablesReport, useValue: {} },
        { provide: CustomTablesDrillDownReport, useValue: {} },
        // Periodic reports, report history, exports and spend over time, which this suite does not call.
        { provide: DailyReportGenerator, useValue: {} },
        { provide: MonthlyReportGenerator, useValue: {} },
        { provide: CustomReportGenerator, useValue: {} },
        { provide: StatementsSummaryReport, useValue: {} },
        { provide: ReportHistoryService, useValue: {} },
        { provide: WorkspaceExportReport, useValue: {} },
        { provide: SpendOverTimeReport, useValue: {} },
        { provide: AuditService, useValue: { createEvent: vi.fn() } },
        { provide: NotificationsService, useValue: { createForWorkspaceMembers: vi.fn() } },
        { provide: CACHE_MANAGER, useValue: { get: vi.fn(), set: vi.fn(), del: vi.fn() } },
        ...ENTITIES.map(entity => ({
          provide: getRepositoryToken(entity),
          useValue: dataSource.getRepository(entity),
        })),
      ],
    }).compile();
    dashboard = moduleRef.get(DashboardService);
    cashFlowMap = moduleRef.get(CashFlowMapService);
    reports = moduleRef.get(ReportsService);
    spendFlow = moduleRef.get(SpendFlowService);
    forecast = moduleRef.get(ForecastService);
    budgets = moduleRef.get(BudgetsService);
    txRepo = dataSource.getRepository(Transaction);

    const workspaces = dataSource.getRepository(Workspace);
    workspaceId = (await workspaces.save({ name: 'Flows WS', currency: 'EUR' })).id;
    const otherWorkspaceId = (await workspaces.save({ name: 'Other WS', currency: 'EUR' })).id;
    userId = (
      await dataSource.getRepository(User).save(
        dataSource.getRepository(User).create({
          email: `flows-${randomUUID()}@example.com`,
          passwordHash: 'x',
          name: 'Flows Tester',
          workspaceId,
        }),
      )
    ).id;
    const categories = dataSource.getRepository(Category);
    groceriesId = (
      await categories.save({ workspaceId, userId, name: 'Groceries', type: CategoryType.EXPENSE })
    ).id;
    salaryId = (
      await categories.save({ workspaceId, userId, name: 'Salary', type: CategoryType.INCOME })
    ).id;
    const walletId = (
      await dataSource
        .getRepository(Wallet)
        .save({ userId, workspaceId, name: 'Cash', currency: 'EUR' })
    ).id;
    const cryptoWalletId = (
      await dataSource
        .getRepository(CryptoWallet)
        .save({ workspaceId, address: '0xabc', label: 'Ledger' })
    ).id;

    const bank = await statement(StatementStatus.COMPLETED);
    const trashed = await statement(StatementStatus.COMPLETED, new Date());
    const failed = await statement(StatementStatus.ERROR);

    // Counted.
    const paid = await income(1000, { statementId: bank });
    const subscribed = await expense(200, { statementId: bank });
    await income(150, { walletId }); // a cash payment: no statement
    await expense(60, { walletId });
    const settling = await income(40, { cryptoWalletId, cryptoAsset: 'USDT' });
    // A dinner paid in crypto, which the person counts as spending.
    await expense(30, { cryptoWalletId, cryptoAsset: 'USDT', countsAsFlow: true });

    // Not counted.
    const waiting = await expense(999, { statementId: bank, isVerified: false });
    const binned = await income(500, { statementId: trashed });
    const unread = await expense(300, { statementId: failed });
    const repeated = await expense(80, { statementId: bank, isDuplicate: true });
    const moved = await expense(500, { statementId: bank, transferPairId: randomUUID() });
    await income(70, { cryptoWalletId, cryptoAsset: 'ETH' }); // a swap leg
    await expense(25, { cryptoWalletId, cryptoAsset: 'USDT' });
    // Counted by hand, then linked as a move to the exchange: a move after all.
    await expense(45, {
      cryptoWalletId,
      cryptoAsset: 'USDT',
      countsAsFlow: true,
      transferPairId: randomUUID(),
    });

    linkedRows = {
      counted: subscribed.id,
      notCounted: [waiting.id, binned.id, unread.id, repeated.id, moved.id],
    };

    // Interest split off a payment (no statement of its own): counted with the
    // first payment, left out with each of the others.
    await expense(7, { walletId, loanInterestOfId: paid.id });
    for (const payment of [waiting, binned, unread, repeated]) {
      await expense(11, { walletId, loanInterestOfId: payment.id });
    }
    // A fee booked beside a transfer goes with the leg that was sent (#1595):
    // counted with the counted move, left out with each leg that does not count.
    await expense(3, { transferFeeOfId: moved.id });
    for (const leg of [waiting, binned, unread, repeated]) {
      await expense(13, { transferFeeOfId: leg.id });
    }
    await txRepo.save(
      txRepo.create({
        workspaceId: otherWorkspaceId,
        transactionDate: new Date(DAY),
        counterpartyName: 'Elsewhere',
        paymentPurpose: 'Not ours',
        currency: 'EUR',
        transactionType: TransactionType.INCOME,
        amount: 10_000,
        credit: 10_000,
        isVerified: true,
      }),
    );

    // The crypto income above is what a customer paid a receivable with.
    const receivable = await dataSource.getRepository(Payable).save(
      dataSource.getRepository(Payable).create({
        workspaceId,
        createdById: userId,
        vendor: 'Customer',
        amount: 40,
        paidAmount: 40,
        currency: 'EUR',
        direction: PayableDirection.RECEIVABLE,
        status: PayableStatus.PAID,
        linkedTransactionId: settling.id,
      }),
    );
    await dataSource.getRepository(PayablePayment).save({
      payableId: receivable.id,
      workspaceId,
      amount: 40,
      paidOn: DAY,
      transactionId: settling.id,
    });
  });

  afterAll(async () => {
    await dataSource?.destroy();
    const admin = new Client({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  });

  const range = { dateFrom: isoDay(MONTH_START), dateTo: isoDay(MONTH_END) };

  it('the dashboard month', async () => {
    const result = await dashboard.getDashboard(userId, workspaceId, 'month', DAY);
    expect(result.snapshot.income30d).toBe(INCOME);
    expect(result.snapshot.expense30d).toBe(EXPENSE);
  });

  it('the dashboard cash flow, day by day', async () => {
    const result = await dashboard.getDashboard(userId, workspaceId, 'month', DAY);
    const sum = (key: 'income' | 'expense') =>
      result.cashFlow.reduce((total, point) => total + point[key], 0);
    expect(sum('income')).toBe(INCOME);
    expect(sum('expense')).toBe(EXPENSE);
  });

  it('the cash flow map', async () => {
    const result = await cashFlowMap.getMap(workspaceId, range, 'en');
    expect(result.income.total).toBe(INCOME);
    expect(result.expense.total).toBe(EXPENSE);
  });

  it('the top categories report', async () => {
    const result = await reports.getTopCategoriesReport(workspaceId, range);
    expect(result.totals.income).toBe(INCOME);
    expect(result.totals.expense).toBe(EXPENSE);
  });

  it('the spend flow', async () => {
    expect((await spendFlow.getSpendFlow(workspaceId, { ...range, type: 'income' })).total).toBe(
      INCOME,
    );
    expect((await spendFlow.getSpendFlow(workspaceId, { ...range, type: 'expense' })).total).toBe(
      EXPENSE,
    );
  });

  it('the forecast history', async () => {
    const result = await forecast.getForecast(workspaceId, { days: 30 });
    expect(result.monthlyIncome).toBe(INCOME);
    expect(result.monthlyExpense).toBe(EXPENSE);
  });

  it("a subscription's charges in the forecast history", async () => {
    const subscription = await dataSource.getRepository(Subscription).save({
      workspaceId,
      vendorName: 'ACME Stream',
      amount: 200,
      currency: 'EUR',
      frequency: SubscriptionFrequency.MONTHLY,
      status: SubscriptionStatus.ACTIVE,
    });
    for (const transactionId of [linkedRows.counted, ...linkedRows.notCounted]) {
      await dataSource.getRepository(SubscriptionCharge).save({
        workspaceId,
        subscriptionId: subscription.id,
        transactionId,
        amount: 200,
        currency: 'EUR',
        chargeDate: new Date(DAY),
        expectedAmount: 200,
        matchStatus: SubscriptionChargeMatchStatus.MATCHED,
      });
    }

    const charges = await subscriptionChargesInHistory(
      txRepo,
      workspaceId,
      new Date(),
      null,
      async amount => amount,
    );

    expect(charges).toEqual([{ subscriptionId: subscription.id, party: 'Someone', amount: 200 }]);

    // Placed on their days: the linked charge comes out of the average, and a
    // subscription added today with nothing linked (its schedule read from its
    // row) takes nothing out.
    const soon = new Date();
    soon.setDate(soon.getDate() + 7);
    const subscriptions = dataSource.getRepository(Subscription);
    await subscriptions.update(subscription.id, { nextChargeDate: soon });
    await subscriptions.save({
      workspaceId,
      vendorName: 'Stream Co',
      amount: 50,
      currency: 'EUR',
      frequency: SubscriptionFrequency.MONTHLY,
      status: SubscriptionStatus.ACTIVE,
      nextChargeDate: soon,
    });
    const result = await forecast.getForecast(workspaceId, { days: 30 });
    expect(result.monthsObserved).toBe(1);
    expect(result.everydayMonthly).toBe(EXPENSE - 200);
  });

  it('a budget on the spending category', async () => {
    await budgets.create(workspaceId, userId, {
      name: 'Groceries',
      categoryId: groceriesId,
      limitAmount: 1000,
      periodType: 'monthly',
    });
    const [budget] = await budgets.findAll(workspaceId, new Date(DAY));
    expect(budget.spentAmount).toBe(EXPENSE);
  });

  it("the cash flow's budgeted share, within the budget's limit", async () => {
    const budgeted = async () =>
      (await dashboard.getDashboard(userId, workspaceId, 'month', DAY)).cashFlow.reduce(
        (total, point) => total + point.budgeted,
        0,
      );
    // The budget above has room for all of it.
    expect(await budgeted()).toBe(EXPENSE);

    const [budget] = await budgets.findAll(workspaceId, new Date(DAY));
    const limit = EXPENSE - 50;
    // Lowered today: last month ended under the old limit, which had room for all of it.
    await budgets.update(budget.id, workspaceId, userId, { limitAmount: limit });
    expect(await budgeted()).toBe(EXPENSE);

    // Last month ended under the lower limit (it was raised only today): the share stops there.
    await dataSource.getRepository(Budget).update(budget.id, {
      limitAmount: 1000,
      limitHistory: [{ until: isoDay(now), amount: limit }],
    });
    expect(await budgeted()).toBe(limit);
  });

  it('takes a fee out with its sent leg in find() options and in the data-health counts (#1595)', async () => {
    // A workspace of its own, with no interest rows: only the fee link decides.
    const own = (await dataSource.getRepository(Workspace).save({ name: 'Fees', currency: 'EUR' })).id;
    const bin = await statement(StatementStatus.COMPLETED, new Date());
    const leg = (fields: Partial<Transaction>) =>
      expense(500, { workspaceId: own, transferPairId: randomUUID(), ...fields });
    const fee = async (sent: Transaction, name: string) =>
      (await expense(2.5, { workspaceId: own, transferFeeOfId: sent.id, counterpartyName: name }))
        .counterpartyName;
    await fee(await leg({}), 'counted');
    await fee(await leg({ isVerified: false }), 'in review');
    await fee(await leg({ statementId: bin }), 'binned');
    await fee(await leg({ isDuplicate: true }), 'duplicate');
    const names = (rows: Transaction[]) =>
      rows.filter(row => row.transferFeeOfId).map(row => row.counterpartyName).sort();

    expect(names(await txRepo.find({ where: countedWhere({ workspaceId: own }) }))).toEqual([
      'counted',
    ]);
    const waiting = onlyFlows(
      txRepo.createQueryBuilder('t').where('t.workspaceId = :own', { own }),
      't',
      { includeUnconfirmed: true },
    );
    expect(names(await waiting.getMany())).toEqual(['counted', 'in review']);
  });

  it('counts a "transfer to account" mirror while a row its leg leads to counts (#2029)', async () => {
    const own = (await dataSource.getRepository(Workspace).save({ name: 'Mirrors', currency: 'EUR' }))
      .id;
    const mirrorOf = async (name: string, leg: Partial<Transaction>) => {
      const transferPairId = randomUUID();
      await expense(30, { workspaceId: own, transferPairId, ...leg });
      await expense(30, {
        workspaceId: own,
        transferPairId,
        transferPairSource: TransferPairSource.MIRROR,
        counterpartyName: name,
      });
    };
    const copyOf = (row: Transaction) => ({ isDuplicate: true, duplicateOfId: row.id });
    const counting = await expense(30, { workspaceId: own });
    const inReview = await expense(30, { workspaceId: own, isVerified: false });
    const nowhere = await expense(30, { workspaceId: own, isDuplicate: true });
    const relayed = await expense(30, { workspaceId: own, ...copyOf(counting) });

    await mirrorOf('leg counts', {});
    await mirrorOf('leg set aside alone', { isDuplicate: true });
    await mirrorOf('copy of a counted row', copyOf(counting));
    await mirrorOf('copy of a copy of a counted row', copyOf(relayed));
    await mirrorOf('copy of a row in review', copyOf(inReview));
    await mirrorOf('copy of a row that counts nowhere', copyOf(nowhere));

    const mirrors = (rows: Transaction[]) =>
      rows
        .filter(row => row.transferPairSource === TransferPairSource.MIRROR)
        .map(row => row.counterpartyName)
        .sort();
    const counted = ['copy of a copy of a counted row', 'copy of a counted row', 'leg counts'];
    expect(mirrors(await txRepo.find({ where: countedWhere({ workspaceId: own }) }))).toEqual(
      counted,
    );
    const waiting = onlyFlows(
      txRepo.createQueryBuilder('t').where('t.workspaceId = :own', { own }),
      't',
      { includeUnconfirmed: true },
    );
    expect(mirrors(await waiting.getMany())).toEqual([
      'copy of a copy of a counted row',
      'copy of a counted row',
      'copy of a row in review',
      'leg counts',
    ]);
  });

  it('asks the planner next to nothing for the interest check', async () => {
    // The estimate decides when Postgres compiles a query (jit_above_cost). A
    // per-row lookup of the payment (`IS NULL OR EXISTS`, or an anti-join) once
    // raised it by a third to twice and more, so the reports spent their time
    // compiling. Planned over a workspace as a real one is: a year of rows on
    // statements (one in the trash), and loan payments with interest split off.
    const busy = (await dataSource.getRepository(Workspace).save({ name: 'Busy', currency: 'EUR' })).id;
    const statements: string[] = [];
    for (let index = 0; index < 12; index++) {
      statements.push(await statement(StatementStatus.COMPLETED, index === 1 ? new Date() : null));
    }
    await dataSource.query('UPDATE statements SET workspace_id = $1 WHERE id = ANY($2)', [busy, statements]);
    await dataSource.query(
      `INSERT INTO transactions (workspace_id, statement_id, transaction_date, counterparty_name,
                                 payment_purpose, currency, transaction_type, amount, debit, is_verified)
       SELECT $1, ($2::uuid[])[1 + g % 12], date '2025-01-01' + (g % 365), 'ACME Store', 'Purchase',
              'EUR', 'expense', 5, 5, g % 10 <> 0
         FROM generate_series(1, 20000) g`,
      [busy, statements],
    );
    await dataSource.query(
      `WITH paid AS (
         INSERT INTO transactions (workspace_id, statement_id, transaction_date, counterparty_name,
                                   payment_purpose, currency, transaction_type, amount, credit, is_verified)
         SELECT $1, $2, date '2025-01-15' + 30 * m, 'ACME Bank', 'Instalment', 'EUR', 'income', 500, 500, true
           FROM generate_series(0, 11) m
         RETURNING id, transaction_date)
       INSERT INTO transactions (workspace_id, transaction_date, counterparty_name, payment_purpose,
                                 currency, transaction_type, amount, debit, is_verified, loan_interest_of_id)
       SELECT $1, transaction_date, 'ACME Bank', 'Interest', 'EUR', 'expense', 40, 40, true, id FROM paid`,
      [busy, statements[0]],
    );
    // Transfers between own accounts, one in ten mirrored by "transfer to account" (#2029).
    await dataSource.query(
      `WITH legs AS (
         SELECT gen_random_uuid() AS pair, g FROM generate_series(1, 1000) g)
       INSERT INTO transactions (workspace_id, statement_id, transaction_date, counterparty_name,
                                 payment_purpose, currency, transaction_type, amount, debit, credit,
                                 is_verified, transfer_pair_id, transfer_pair_source)
       SELECT $1, CASE WHEN side = 'expense' THEN $2::uuid END, date '2025-01-01' + (g % 365),
              'Member One', 'Savings', 'EUR', side::transaction_type_enum, 50,
              CASE WHEN side = 'expense' THEN 50 END, CASE WHEN side = 'income' THEN 50 END, true, pair,
              CASE WHEN side = 'income' AND g % 10 = 0 THEN 'mirror' ELSE 'manual' END
         FROM legs CROSS JOIN (VALUES ('expense'), ('income')) sides(side)`,
      [busy, statements[0]],
    );
    // Fees booked beside transfers, linked as interest is (#1595).
    await dataSource.query(
      `WITH sent AS (
         INSERT INTO transactions (workspace_id, statement_id, transaction_date, counterparty_name,
                                   payment_purpose, currency, transaction_type, amount, debit, is_verified)
         SELECT $1, $2, date '2025-01-20' + 30 * m, 'Member One', 'Savings', 'EUR', 'expense', 500, 500, true
           FROM generate_series(0, 11) m
         RETURNING id, transaction_date)
       INSERT INTO transactions (workspace_id, transaction_date, counterparty_name, payment_purpose,
                                 currency, transaction_type, amount, debit, is_verified, transfer_fee_of_id)
       SELECT $1, transaction_date, 'Member One', 'Fee', 'EUR', 'expense', 2.5, 2.5, true, id FROM sent`,
      [busy, statements[0]],
    );
    await dataSource.query('ANALYZE transactions');
    await dataSource.query('ANALYZE statements');
    const cost = async (where: string) => {
      const [{ 'QUERY PLAN': plan }] = await dataSource.query(
        `EXPLAIN (FORMAT JSON) SELECT sum(t.amount) FROM transactions t
          WHERE t.workspace_id = $1 AND t.transaction_date BETWEEN '2025-01-01' AND '2025-12-31' AND ${where}`,
        [busy],
      );
      return plan[0].Plan['Total Cost'] as number;
    };
    const ownChecks =
      't.is_verified = true AND t.is_duplicate = false AND NOT EXISTS (SELECT 1 FROM statements trashed WHERE trashed.id = t.statement_id AND trashed.deleted_at IS NOT NULL)';
    // A list built once (about a hundred) and a hash probe per row; a lookup per
    // row of the year's 20 000 costs well over a thousand.
    expect((await cost(countedSql('t'))) - (await cost(ownChecks))).toBeLessThan(600);
  });
});
