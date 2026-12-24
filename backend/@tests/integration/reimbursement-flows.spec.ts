/**
 * Integration test — money paid back for an expense, against a real Postgres.
 *
 * A repayment linked to an expense (`reimbursement_of_id`) is never income: it
 * takes spending off that expense's category in the repayment's month, as a
 * refund does, and only while the expense itself counts. A repayment of the
 * whole expense in its own currency still pairs the two rows, which then leave
 * every total. Linking files the repayment under the expense's category (and
 * unlinking puts the old one back), refuses more than the expense cost, and
 * never teaches the payee that category. "Someone owes me" counts a repayment
 * in another currency at its day's rate, and the picker offers the expenses
 * still owed first, never another member's private one.
 */
import { ConflictException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Test } from '@nestjs/testing';
import { Client } from 'pg';
import { DataSource, type Repository } from 'typeorm';
import {
  countedSql,
  onlyFlows,
  repaidExpenseCountsSql,
} from '../../src/common/utils/counted-transactions.util';
import * as entityIndex from '../../src/entities';
import {
  AuditEvent,
  BankName,
  Category,
  CategoryType,
  CryptoWallet,
  FileType,
  OwedAmount,
  Statement,
  StatementStatus,
  Transaction,
  TransactionType,
  User,
  Workspace,
  WorkspaceMember,
  WorkspaceRole,
} from '../../src/entities';
import { AuditService } from '../../src/modules/audit/audit.service';
import { BalanceService } from '../../src/modules/balance/balance.service';
import { BudgetWithinLimitService } from '../../src/modules/budgets/budget-within-limit.service';
import { BudgetsService } from '../../src/modules/budgets/budgets.service';
import { onlyPayeeEvidence } from '../../src/modules/classification/engine/payee-evidence';
import { DashboardService } from '../../src/modules/dashboard/dashboard.service';
import { ExchangeRatesService } from '../../src/modules/exchange-rates/exchange-rates.service';
import { ForecastService } from '../../src/modules/forecast/forecast.service';
import { GoalsService } from '../../src/modules/goals/goals.service';
import { NotificationsService } from '../../src/modules/notifications/notifications.service';
import { OwedToMeService } from '../../src/modules/owed-to-me/owed-to-me.service';
import { CashFlowMapService } from '../../src/modules/reports/cash-flow-map.service';
import { CustomReportGenerator } from '../../src/modules/reports/custom-report.report';
import { CustomTablesDrillDownReport } from '../../src/modules/reports/custom-tables-drilldown.report';
import { CustomTablesReport } from '../../src/modules/reports/custom-tables-report.report';
import { CustomTablesSummaryReport } from '../../src/modules/reports/custom-tables-summary.report';
import { assertRepaymentLinkKept, saveEdit } from '../../src/modules/transactions/helpers/edited-amounts';
import {
  setAsideStatementRows,
  takeBackStatementRows,
} from '../../src/modules/transactions/helpers/take-back-rows';
import { FileOldRepaymentsUnderExpense1796252200000 } from '../../src/migrations/1796252200000-FileOldRepaymentsUnderExpense';
import { CategorySummaryService } from '../../src/modules/categories/category-summary.service';
import { DailyReportGenerator } from '../../src/modules/reports/daily-report.report';
import { MonthlyReportGenerator } from '../../src/modules/reports/monthly-report.report';
import { ReportHistoryService } from '../../src/modules/reports/report-history.service';
import { ReportTemplateGenerator } from '../../src/modules/reports/report-templates.report';
import { ReportsService } from '../../src/modules/reports/reports.service';
import { SpendFlowService } from '../../src/modules/reports/spend-flow.service';
import { SpendOverTimeReport } from '../../src/modules/reports/spend-over-time.report';
import { StatementsSummaryReport } from '../../src/modules/reports/statements-summary.report';
import { TemplateReportRowsLoader } from '../../src/modules/reports/template-report-rows.loader';
import { TopCategoriesReport } from '../../src/modules/reports/top-categories.report';
import { WorkspaceExportReport } from '../../src/modules/reports/workspace-export.report';
import { SubscriptionsService } from '../../src/modules/subscriptions/subscriptions.service';
import { TaxReserveService } from '../../src/modules/tax/tax-reserve.service';
import { ReimbursementService } from '../../src/modules/transactions/services/reimbursement.service';
import { TransactionTotalsService } from '../../src/modules/transactions/services/transaction-totals.service';
import { WorkspaceCurrencyService } from '../../src/modules/workspaces/workspace-currency.service';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_reimbursement_flows_${process.pid}`;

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

// Rows sit in the middle of last month: inside a month report and the dashboard month.
const now = new Date();
const MONTH_START = new Date(now.getFullYear(), now.getMonth() - 1, 1);
const MONTH_END = new Date(now.getFullYear(), now.getMonth(), 0);
const DAY = isoDay(new Date(now.getFullYear(), now.getMonth() - 1, 15));
const EARLIER_DAY = isoDay(new Date(now.getFullYear(), now.getMonth() - 1, 5));
const range = { dateFrom: isoDay(MONTH_START), dateTo: isoDay(MONTH_END) };

/** A dollar is half a euro, on every day: enough to tell a converted sum from a raw one. */
const USD_IN_EUR = 0.5;
const rateOf = (from: string, to: string): number | null => {
  if (from === to) return 1;
  if (from === 'USD' && to === 'EUR') return USD_IN_EUR;
  if (from === 'EUR' && to === 'USD') return 1 / USD_IN_EUR;
  return null;
};

describe('money paid back for an expense (real Postgres)', () => {
  vi.setConfig({ testTimeout: 180_000 });

  let dataSource: DataSource;
  let txRepo: Repository<Transaction>;
  let dashboard: DashboardService;
  let cashFlowMap: CashFlowMapService;
  let reports: ReportsService;
  let spendFlow: SpendFlowService;
  let budgets: BudgetsService;
  let reimbursements: ReimbursementService;
  let owedToMe: OwedToMeService;
  let transactionTotals: TransactionTotalsService;
  let daily: DailyReportGenerator;
  let categorySummary: CategorySummaryService;

  /** One workspace per case, so each one's totals are its own rows only. */
  type World = {
    workspaceId: string;
    userId: string;
    memberId: string;
    restaurantsId: string;
    salaryId: string;
    cryptoWalletId: string;
  };

  async function world(): Promise<World> {
    const workspaceId = (
      await dataSource.getRepository(Workspace).save({ name: 'Repayments WS', currency: 'EUR' })
    ).id;
    const userId = (
      await dataSource.getRepository(User).save(
        dataSource.getRepository(User).create({
          email: `repay-${randomUUID()}@example.com`,
          passwordHash: 'x',
          name: 'Member One',
          workspaceId,
        }),
      )
    ).id;
    const memberId = (
      await dataSource.getRepository(WorkspaceMember).save({ workspaceId, userId, role: WorkspaceRole.OWNER })
    ).id;
    const categories = dataSource.getRepository(Category);
    const restaurantsId = (
      await categories.save({ workspaceId, userId, name: 'Restaurants', type: CategoryType.EXPENSE })
    ).id;
    const salaryId = (
      await categories.save({ workspaceId, userId, name: 'Salary', type: CategoryType.INCOME })
    ).id;
    const cryptoWalletId = (
      await dataSource
        .getRepository(CryptoWallet)
        .save({ workspaceId, address: `0x${randomUUID().slice(0, 8)}`, label: 'Ledger' })
    ).id;
    return { workspaceId, userId, memberId, restaurantsId, salaryId, cryptoWalletId };
  }

  const row = (w: World, fields: Partial<Transaction>) =>
    txRepo.save(
      txRepo.create({
        workspaceId: w.workspaceId,
        transactionDate: new Date(DAY),
        counterpartyName: 'Friend One',
        paymentPurpose: 'Payment',
        currency: 'EUR',
        transactionType: TransactionType.EXPENSE,
        isVerified: true,
        ...fields,
      }),
    );
  const expense = (w: World, amount: number, fields: Partial<Transaction> = {}) =>
    row(w, { amount, debit: amount, credit: null, categoryId: w.restaurantsId, ...fields });
  const repayment = (w: World, amount: number, fields: Partial<Transaction> = {}) =>
    row(w, {
      transactionType: TransactionType.INCOME,
      amount,
      credit: amount,
      debit: null,
      categoryId: null,
      ...fields,
    });
  const crypto = (w: World) => ({ cryptoWalletId: w.cryptoWalletId, cryptoAsset: 'USDT' });

  /** A statement the rows of a case can sit on. */
  const statementOf = async (w: World) =>
    (
      await dataSource.getRepository(Statement).save(
        dataSource.getRepository(Statement).create({
          userId: w.userId,
          workspaceId: w.workspaceId,
          fileName: 'march.pdf',
          filePath: `/tmp/${randomUUID()}.pdf`,
          fileType: FileType.PDF,
          fileSize: 1,
          fileHash: randomUUID(),
          bankName: BankName.OTHER,
          status: StatementStatus.COMPLETED,
          currency: 'EUR',
        }),
      )
    ).id;

  /** The statement goes to the trash and comes back, as the trash screen does it. */
  const trashStatement = (w: World, id: string) =>
    dataSource.transaction(async manager => {
      await setAsideStatementRows(manager, w.workspaceId, [id]);
      await manager.getRepository(Statement).update(id, { deletedAt: new Date() });
    });
  const restoreStatement = async (w: World, id: string) => {
    const { deletedAt } = await dataSource.getRepository(Statement).findOneByOrFail({ id });
    return dataSource.transaction(async manager => {
      await manager.getRepository(Statement).update(id, { deletedAt: null });
      return takeBackStatementRows(manager, w.workspaceId, [id], new Map([[id, deletedAt as Date]]));
    });
  };

  /** The same two figures as every screen shows them: they must agree. */
  async function totals(w: World) {
    const month = await dashboard.getDashboard(w.userId, w.workspaceId, 'month', DAY);
    const map = await cashFlowMap.getMap(w.workspaceId, range, 'en');
    const top = await reports.getTopCategoriesReport(w.workspaceId, range);
    const flowIncome = (await spendFlow.getSpendFlow(w.workspaceId, { ...range, type: 'income' }))
      .total;
    const flowExpense = (
      await spendFlow.getSpendFlow(w.workspaceId, { ...range, type: 'expense' })
    ).total;
    expect(map.income.total).toBe(month.snapshot.income30d);
    expect(map.expense.total).toBe(month.snapshot.expense30d);
    expect(top.totals.income ?? 0).toBe(month.snapshot.income30d);
    expect(top.totals.expense ?? 0).toBe(month.snapshot.expense30d);
    expect(flowIncome).toBe(month.snapshot.income30d);
    expect(flowExpense).toBe(month.snapshot.expense30d);
    // The Statements screens: the tiles over the list, and the summary report.
    const tiles = await transactionTotals.totals(
      w.workspaceId,
      { dateFrom: MONTH_START, dateTo: MONTH_END },
      null,
    );
    const eur = tiles.currencies.find(row => row.currency === 'EUR');
    expect(eur?.income ?? 0).toBe(month.snapshot.income30d);
    expect(eur?.spending ?? 0).toBe(month.snapshot.expense30d);
    const summary = await reports.getStatementsSummary(w.workspaceId, 3650);
    expect(summary.totals.income ?? 0).toBe(month.snapshot.income30d);
    expect(summary.totals.expense ?? 0).toBe(month.snapshot.expense30d);
    // Every row of a case is on DAY: that day's report has the month's figures.
    const day = await daily.generateDailyReport(w.workspaceId, DAY);
    expect(day.summary.incomeTotal ?? 0).toBe(month.snapshot.income30d);
    expect(day.summary.expenseTotal ?? 0).toBe(month.snapshot.expense30d);
    const restaurants = top.categories.find(
      category => category.id === w.restaurantsId && category.type === 'expense',
    );
    return {
      income: month.snapshot.income30d,
      expense: month.snapshot.expense30d,
      restaurants: restaurants?.amount ?? 0,
    };
  }

  async function restaurantsBudgetSpent(w: World) {
    await budgets.create(w.workspaceId, w.userId, {
      name: 'Restaurants',
      categoryId: w.restaurantsId,
      limitAmount: 1000,
      periodType: 'monthly',
    });
    const [budget] = await budgets.findAll(w.workspaceId, new Date(DAY));
    return budget.spentAmount;
  }

  const reload = (id: string) => txRepo.findOneByOrFail({ id });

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

    const rates = {
      getRate: vi.fn(async (from: string, to: string) => rateOf(from, to) ?? 1),
      getRateOrNull: vi.fn(async (from: string, to: string) => rateOf(from, to)),
      convert: vi.fn(
        async (amount: number, from: string, to: string) => amount * (rateOf(from, to) ?? 1),
      ),
      coverageForWorkspace: vi.fn(async () => []),
    };
    // The audit trail is where linking keeps the category it replaced: stored for real.
    const audit = {
      createEvent: vi.fn(async (dto: Partial<AuditEvent>, manager?: { getRepository: DataSource['getRepository'] }) =>
        (manager ?? dataSource)
          .getRepository(AuditEvent)
          .save({ actorLabel: 'Member One', ...dto } as AuditEvent),
      ),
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
        ReimbursementService,
        OwedToMeService,
        TransactionTotalsService,
        { provide: DataSource, useValue: dataSource },
        { provide: ExchangeRatesService, useValue: rates },
        { provide: AuditService, useValue: audit },
        { provide: GoalsService, useValue: { findAll: vi.fn(async () => []) } },
        {
          provide: SubscriptionsService,
          useValue: { getSummary: vi.fn(async () => ({ totalMonthlyCost: 0 })) },
        },
        { provide: TaxReserveService, useValue: { getReserve: vi.fn(async () => null) } },
        { provide: BalanceService, useValue: {} },
        { provide: ReportTemplateGenerator, useValue: {} },
        { provide: CustomTablesSummaryReport, useValue: {} },
        { provide: CustomTablesReport, useValue: {} },
        { provide: CustomTablesDrillDownReport, useValue: {} },
        DailyReportGenerator,
        CategorySummaryService,
        { provide: MonthlyReportGenerator, useValue: {} },
        { provide: CustomReportGenerator, useValue: {} },
        StatementsSummaryReport,
        { provide: ReportHistoryService, useValue: {} },
        { provide: WorkspaceExportReport, useValue: {} },
        { provide: SpendOverTimeReport, useValue: {} },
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
    budgets = moduleRef.get(BudgetsService);
    reimbursements = moduleRef.get(ReimbursementService);
    owedToMe = moduleRef.get(OwedToMeService);
    transactionTotals = moduleRef.get(TransactionTotalsService);
    daily = moduleRef.get(DailyReportGenerator);
    categorySummary = moduleRef.get(CategorySummaryService);
    txRepo = dataSource.getRepository(Transaction);
  });

  afterAll(async () => {
    await dataSource?.destroy();
    const admin = new Client({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  });

  it('a part paid back on the bank lowers the expense category and is no income', async () => {
    const w = await world();
    const dinner = await expense(w, 40);
    const back = await repayment(w, 15);
    expect(await totals(w)).toEqual({ income: 15, expense: 40, restaurants: 40 });

    expect(await reimbursements.link(w.workspaceId, back.id, dinner.id, w.userId)).toEqual({
      full: false,
      transferPairId: null,
    });

    expect(await totals(w)).toEqual({ income: 0, expense: 25, restaurants: 25 });
    expect(await restaurantsBudgetSpent(w)).toBe(25);
    expect(await reload(back.id)).toMatchObject({
      categoryId: w.restaurantsId,
      reimbursementOfId: dinner.id,
      transferPairId: null,
    });
  });

  it('keeps an expense category the repayment already had', async () => {
    const w = await world();
    const groceriesId = (
      await dataSource
        .getRepository(Category)
        .save({ workspaceId: w.workspaceId, name: 'Groceries', type: CategoryType.EXPENSE })
    ).id;
    const dinner = await expense(w, 40);
    const back = await repayment(w, 15, { categoryId: groceriesId });
    await reimbursements.link(w.workspaceId, back.id, dinner.id, w.userId);
    expect((await reload(back.id)).categoryId).toBe(groceriesId);
  });

  it('files a repayment from an income category under the expense, and still as a refund without one', async () => {
    const w = await world();
    const dinner = await expense(w, 40);
    const back = await repayment(w, 10, { categoryId: w.salaryId });
    await reimbursements.link(w.workspaceId, back.id, dinner.id, w.userId);
    expect((await reload(back.id)).categoryId).toBe(w.restaurantsId);

    // An expense with no category: the link alone makes the repayment a refund,
    // and it leaves an income category, or it would show as negative Salary spending.
    const taxi = await expense(w, 30, { categoryId: null });
    const fare = await repayment(w, 12, { categoryId: w.salaryId });
    await reimbursements.link(w.workspaceId, fare.id, taxi.id, w.userId);
    expect((await reload(fare.id)).categoryId).toBeNull();
    expect(await totals(w)).toMatchObject({ income: 0, expense: 40 + 30 - 10 - 12 });
    const top = await reports.getTopCategoriesReport(w.workspaceId, range);
    expect(top.categories.some(category => category.id === w.salaryId)).toBe(false);

    await reimbursements.unlink(w.workspaceId, fare.id, w.userId);
    expect((await reload(fare.id)).categoryId).toBe(w.salaryId);
  });

  it('a repayment moved into an income category later reads the same on its category page', async () => {
    const w = await world();
    const dinner = await expense(w, 40);
    const back = await repayment(w, 12);
    await reimbursements.link(w.workspaceId, back.id, dinner.id, w.userId);
    await txRepo.update({ id: back.id }, { categoryId: w.salaryId });

    const top = await reports.getTopCategoriesReport(w.workspaceId, range);
    const salary = top.categories.find(category => category.id === w.salaryId);
    expect(salary?.amount).toBe(-12);
    const page = await categorySummary.summary(w.workspaceId, w.salaryId, null, DAY);
    expect(page.months.find(entry => entry.month === DAY.slice(0, 7))?.amount).toBe(-12);
  });

  it('a repayment of a crypto expense nobody counts counts nowhere', async () => {
    const w = await world();
    const loan = await expense(w, 300, { ...crypto(w), categoryId: null });
    const bankBack = await repayment(w, 100);
    const cryptoBack = await repayment(w, 50, crypto(w));
    await reimbursements.link(w.workspaceId, bankBack.id, loan.id, w.userId);
    await reimbursements.link(w.workspaceId, cryptoBack.id, loan.id, w.userId);
    expect(await totals(w)).toEqual({ income: 0, expense: 0, restaurants: 0 });
    // Still money that arrived: balances count rows by `countedSql`, which leaves it in.
    const [{ arrived }] = await dataSource.query(
      `SELECT count(*)::int AS arrived FROM transactions t WHERE t.id = $1 AND ${countedSql('t')}`,
      [bankBack.id],
    );
    expect(arrived).toBe(1);
  });

  it('a repayment of an expense left out of budgets counts nowhere', async () => {
    const w = await world();
    const car = await expense(w, 200, { excludedFromBudgets: true });
    const back = await repayment(w, 80);
    await reimbursements.link(w.workspaceId, back.id, car.id, w.userId);
    expect(await totals(w)).toEqual({ income: 0, expense: 0, restaurants: 0 });
  });

  it('a crypto repayment of a bank expense lowers spending', async () => {
    const w = await world();
    const dinner = await expense(w, 60);
    const back = await repayment(w, 20, crypto(w));
    expect(await totals(w)).toEqual({ income: 0, expense: 60, restaurants: 60 });
    await reimbursements.link(w.workspaceId, back.id, dinner.id, w.userId);
    expect(await totals(w)).toEqual({ income: 0, expense: 40, restaurants: 40 });
  });

  it('a repayment in full still pairs both rows, which leave the totals', async () => {
    const w = await world();
    const dinner = await expense(w, 200);
    const back = await repayment(w, 200);
    const linked = await reimbursements.link(w.workspaceId, back.id, dinner.id, w.userId);
    expect(linked.full).toBe(true);
    const [a, b] = await Promise.all([reload(dinner.id), reload(back.id)]);
    expect(a.transferPairId).toBe(linked.transferPairId);
    expect(b.transferPairId).toBe(linked.transferPairId);
    expect(b.transferPairKind).toBe('reimbursement');
    expect(await totals(w)).toEqual({ income: 0, expense: 0, restaurants: 0 });

    await reimbursements.unlink(w.workspaceId, back.id, w.userId);
    expect(await reload(back.id)).toMatchObject({ transferPairId: null, categoryId: null });
    expect(await totals(w)).toEqual({ income: 200, expense: 200, restaurants: 200 });
  });

  it('refuses more than the expense cost, in its currency at the day rate', async () => {
    const w = await world();
    const dinner = await expense(w, 40);
    const first = await repayment(w, 30);
    await reimbursements.link(w.workspaceId, first.id, dinner.id, w.userId);
    const tooMuch = await repayment(w, 15);
    await expect(
      reimbursements.link(w.workspaceId, tooMuch.id, dinner.id, w.userId),
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'TRANSACTION_REIMBURSEMENT_OVER_COST' },
    });
    expect((await reload(tooMuch.id)).reimbursementOfId).toBeNull();

    // $20 is €10 that day: it fits in the €10 still open.
    const dollars = await repayment(w, 20, { currency: 'USD' });
    await reimbursements.link(w.workspaceId, dollars.id, dinner.id, w.userId);
    const more = await repayment(w, 2, { currency: 'USD' });
    await expect(reimbursements.link(w.workspaceId, more.id, dinner.id, w.userId)).rejects.toMatchObject({
      status: 409,
    });

    // No rate for the currency: nothing to hold it against, so it links.
    const unknown = await repayment(w, 5, { currency: 'XAU' });
    await reimbursements.link(w.workspaceId, unknown.id, dinner.id, w.userId);
    // It does not open the cap for the next ones: the rest is still held to the cost.
    const euroMore = await repayment(w, 1);
    await expect(
      reimbursements.link(w.workspaceId, euroMore.id, dinner.id, w.userId),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('a repayment in another currency lowers what is still owed, at its day rate', async () => {
    const w = await world();
    const loan = await expense(w, 300, crypto(w));
    await owedToMe.set(w.workspaceId, loan.id, 'Friend One', 300);
    const back = await repayment(w, 100, { currency: 'USD' });
    await reimbursements.link(w.workspaceId, back.id, loan.id, w.userId);
    const { owed } = await owedToMe.forTransaction(w.workspaceId, loan.id, w.memberId);
    expect(owed).toMatchObject({ amount: 300, open: 300 - 100 * USD_IN_EUR });
    const list = await owedToMe.list(w.workspaceId, w.memberId);
    expect(list.people[0]).toMatchObject({ person: 'Friend One', open: 250 });

    // A row with no currency of its own is in the workspace's (EUR): €10 closes $20 of a dollar dinner.
    const dinner = await expense(w, 30, { currency: 'USD' });
    await owedToMe.set(w.workspaceId, dinner.id, 'Friend One', 30);
    const euros = await repayment(w, 10, { currency: '' });
    await reimbursements.link(w.workspaceId, euros.id, dinner.id, w.userId);
    const dollars = await owedToMe.forTransaction(w.workspaceId, dinner.id, w.memberId);
    expect(dollars.owed).toMatchObject({ amount: 30, open: 30 - 10 / USD_IN_EUR });
  });

  it('a repayment on a statement in the trash pays back nothing (#2022)', async () => {
    const w = await world();
    const dinner = await expense(w, 40);
    await owedToMe.set(w.workspaceId, dinner.id, 'Friend One', 40);
    const statementId = await statementOf(w);
    const back = 25;
    const first = await repayment(w, back, { statementId });
    await reimbursements.link(w.workspaceId, first.id, dinner.id, w.userId);
    expect((await owedToMe.forTransaction(w.workspaceId, dinner.id, w.memberId)).owed).toMatchObject(
      { open: 40 - back },
    );

    // The statement goes to the trash: its repayment counts nowhere, the debt is open again.
    await dataSource.getRepository(Statement).update(statementId, { deletedAt: new Date() });
    expect(await totals(w)).toMatchObject({ expense: 40 });
    expect((await owedToMe.forTransaction(w.workspaceId, dinner.id, w.memberId)).owed).toMatchObject(
      { open: 40 },
    );
    expect((await owedToMe.list(w.workspaceId, w.memberId)).people[0]).toMatchObject({ open: 40 });

    // The same money uploaded again links: the row in the trash is not held against the cost.
    const again = await repayment(w, back);
    await reimbursements.link(w.workspaceId, again.id, dinner.id, w.userId);
    expect((await owedToMe.forTransaction(w.workspaceId, dinner.id, w.memberId)).owed).toMatchObject(
      { open: 40 - back },
    );
  });

  it('a repayment flagged as a suspected duplicate pays back nothing (#2022)', async () => {
    const w = await world();
    const dinner = await expense(w, 40);
    await owedToMe.set(w.workspaceId, dinner.id, 'Friend One', 40);
    const back = 25;
    const copy = await repayment(w, back);
    await reimbursements.link(w.workspaceId, copy.id, dinner.id, w.userId);
    const original = await repayment(w, back);
    await txRepo.update(copy.id, { isDuplicate: true, duplicateOfId: original.id });

    // The copy counts nowhere: the debt is open again, and the row it copies links.
    expect((await owedToMe.forTransaction(w.workspaceId, dinner.id, w.memberId)).owed).toMatchObject(
      { open: 40 },
    );
    await reimbursements.link(w.workspaceId, original.id, dinner.id, w.userId);
    expect((await owedToMe.forTransaction(w.workspaceId, dinner.id, w.memberId)).owed).toMatchObject(
      { open: 40 - back },
    );
  });

  it('a statement back from the trash never pays an expense back twice (#2022)', async () => {
    const w = await world();
    const cost = 40;
    const back = 25;
    const dinner = await expense(w, cost);
    await owedToMe.set(w.workspaceId, dinner.id, 'Friend One', cost);
    const statementId = await statementOf(w);
    const first = await repayment(w, back, { statementId });
    await reimbursements.link(w.workspaceId, first.id, dinner.id, w.userId);
    await trashStatement(w, statementId);
    const again = await repayment(w, back);
    await reimbursements.link(w.workspaceId, again.id, dinner.id, w.userId);

    // Both rows are approved: the restore flags none of the rows stored meanwhile,
    // and the restored one, which the new link replaced, becomes its copy.
    await restoreStatement(w, statementId);
    expect(await reload(first.id)).toMatchObject({ isDuplicate: true, duplicateOfId: again.id });
    expect(await reload(again.id)).toMatchObject({ isDuplicate: false });
    expect(await totals(w)).toMatchObject({ expense: cost - back, restaurants: cost - back });
    expect((await owedToMe.forTransaction(w.workspaceId, dinner.id, w.memberId)).owed).toMatchObject(
      { open: cost - back },
    );
    // What is still open links.
    const rest = await repayment(w, cost - back);
    await reimbursements.link(w.workspaceId, rest.id, dinner.id, w.userId);
    expect((await owedToMe.forTransaction(w.workspaceId, dinner.id, w.memberId)).owed).toMatchObject(
      { open: 0 },
    );
  });

  it('a statement back from the trash keeps its repayment when the expense has room (#2022)', async () => {
    const w = await world();
    const dinner = await expense(w, 40);
    await owedToMe.set(w.workspaceId, dinner.id, 'Friend One', 40);
    const statementId = await statementOf(w);
    const first = await repayment(w, 25, { statementId });
    await reimbursements.link(w.workspaceId, first.id, dinner.id, w.userId);
    await trashStatement(w, statementId);
    const other = await repayment(w, 10, { counterpartyName: 'Friend Two' });
    await reimbursements.link(w.workspaceId, other.id, dinner.id, w.userId);

    await restoreStatement(w, statementId);
    expect(await reload(first.id)).toMatchObject({ isDuplicate: false });
    expect((await owedToMe.forTransaction(w.workspaceId, dinner.id, w.memberId)).owed).toMatchObject(
      { open: 5 },
    );
  });

  it('unlinking puts the totals and the category back', async () => {
    const w = await world();
    const dinner = await expense(w, 40);
    const back = await repayment(w, 15, { categoryId: w.salaryId });
    await reimbursements.link(w.workspaceId, back.id, dinner.id, w.userId);
    expect(await totals(w)).toEqual({ income: 0, expense: 25, restaurants: 25 });

    await reimbursements.unlink(w.workspaceId, back.id, w.userId);
    expect(await reload(back.id)).toMatchObject({ reimbursementOfId: null, categoryId: w.salaryId });
    expect(await totals(w)).toEqual({ income: 15, expense: 40, restaurants: 40 });

    // A category the person chose after linking is theirs: unlinking leaves it.
    const groceriesId = (
      await dataSource
        .getRepository(Category)
        .save({ workspaceId: w.workspaceId, name: 'Groceries', type: CategoryType.EXPENSE })
    ).id;
    await reimbursements.link(w.workspaceId, back.id, dinner.id, w.userId);
    await txRepo.update(back.id, { categoryId: groceriesId });
    await reimbursements.unlink(w.workspaceId, back.id, w.userId);
    expect((await reload(back.id)).categoryId).toBe(groceriesId);

    // Linked again without a change of category (it already was an expense one), then
    // unlinked: the older link's record is no reason to move it.
    await txRepo.update(back.id, { categoryId: w.restaurantsId });
    await reimbursements.link(w.workspaceId, back.id, dinner.id, w.userId);
    await reimbursements.unlink(w.workspaceId, back.id, w.userId);
    expect((await reload(back.id)).categoryId).toBe(w.restaurantsId);
  });

  it('keeps the amount and type of both rows while a part is paid back', async () => {
    const w = await world();
    const dinner = await expense(w, 40);
    const back = await repayment(w, 15);
    await reimbursements.link(w.workspaceId, back.id, dinner.id, w.userId);
    const [linkedDinner, linkedBack] = [await reload(dinner.id), await reload(back.id)];
    const kept = (before: Transaction, after: Partial<Transaction>) =>
      assertRepaymentLinkKept(dataSource.manager, before, { ...before, ...after });

    await expect(kept(linkedDinner, { amount: 10 })).rejects.toThrow(ConflictException);
    await expect(kept(linkedDinner, { transactionType: TransactionType.INCOME })).rejects.toThrow(
      ConflictException,
    );
    await expect(kept(linkedBack, { amount: 60 })).rejects.toThrow(ConflictException);
    await expect(kept(linkedDinner, { comments: 'Trip' })).resolves.toBeUndefined();

    await reimbursements.unlink(w.workspaceId, back.id, w.userId);
    await expect(kept(await reload(dinner.id), { amount: 10 })).resolves.toBeUndefined();
  });

  it('files repayments linked before it under their expense, and puts them back on the way down', async () => {
    const w = await world();
    const dinner = await expense(w, 40);
    const taxi = await expense(w, 30, { categoryId: null });
    // Linked the old way: the link alone, the category left as it was.
    const back = await repayment(w, 10, {
      reimbursementOfId: dinner.id,
      categoryId: w.salaryId,
      categoryReason: 'Salary rule',
    });
    const unfiled = await repayment(w, 5, { reimbursementOfId: dinner.id });
    const fare = await repayment(w, 12, { reimbursementOfId: taxi.id, categoryId: w.salaryId });
    const chosen = await repayment(w, 8, { reimbursementOfId: taxi.id, categoryId: w.restaurantsId });
    // Left alone: a row edited into an expense since, and a full repayment (paired, it counts nowhere).
    const flipped = await expense(w, 25, { categoryId: null, reimbursementOfId: dinner.id });
    const lunch = await expense(w, 20);
    const fullBack = await repayment(w, 20, {
      reimbursementOfId: lunch.id,
      categoryId: w.salaryId,
      transferPairId: randomUUID(),
    });
    await txRepo.update({ id: lunch.id }, { transferPairId: (await reload(fullBack.id)).transferPairId });
    const migration = new FileOldRepaymentsUnderExpense1796252200000();
    const runner = dataSource.createQueryRunner();
    const backfilled = () =>
      dataSource
        .getRepository(AuditEvent)
        .createQueryBuilder('event')
        .where('event.workspace_id = :workspaceId', { workspaceId: w.workspaceId })
        .andWhere(`event.meta ->> 'backfill' = :name`, { name: migration.name })
        .getCount();
    try {
      await migration.up(runner);
      expect((await reload(back.id)).categoryId).toBe(w.restaurantsId);
      expect((await reload(unfiled.id)).categoryId).toBe(w.restaurantsId);
      expect((await reload(fare.id)).categoryId).toBeNull();
      expect((await reload(chosen.id)).categoryId).toBe(w.restaurantsId);
      expect((await reload(flipped.id)).categoryId).toBeNull();
      expect((await reload(fullBack.id)).categoryId).toBe(w.salaryId);
      expect(await backfilled()).toBe(3);
      expect(await totals(w)).toMatchObject({
        income: 0,
        expense: 40 + 30 + 25 - 10 - 5 - 12 - 8,
        restaurants: 40 - 10 - 5 - 8,
      });

      // Unlinking one of them later puts its old category back, as for a new link.
      await reimbursements.unlink(w.workspaceId, fare.id, w.userId);
      expect((await reload(fare.id)).categoryId).toBe(w.salaryId);

      await migration.down(runner);
      expect(await reload(back.id)).toMatchObject({
        categoryId: w.salaryId,
        categoryReason: 'Salary rule',
      });
      expect((await reload(unfiled.id)).categoryId).toBeNull();
      expect((await reload(fare.id)).categoryId).toBe(w.salaryId);
      expect((await reload(chosen.id)).categoryId).toBe(w.restaurantsId);
      expect(await backfilled()).toBe(0);
    } finally {
      await runner.release();
    }
  });

  it('keeps a repayment of an expense still waiting in the counts that look at waiting rows', async () => {
    const w = await world();
    const waiting = await expense(w, 40, { isVerified: false, categoryId: null });
    const back = await repayment(w, 15, { isVerified: false, reimbursementOfId: waiting.id });
    const found = (options?: { includeUnconfirmed?: boolean }) =>
      onlyFlows(txRepo.createQueryBuilder('t').where('t.id = :id', { id: back.id }), 't', options).getCount();
    // Review's "uncategorized" queue and data health ask for waiting rows too.
    expect(await found({ includeUnconfirmed: true })).toBe(1);
    expect(await found()).toBe(0);
  });

  it('an amount edit and a link made at the same moment cannot both pass', async () => {
    for (let run = 0; run < 5; run++) {
      const w = await world();
      const dinner = await expense(w, 40);
      const back = await repayment(w, 25);
      const edited = await reload(dinner.id);
      const before = { ...edited };
      Object.assign(edited, { amount: 10, debit: 10 });
      const results = await Promise.allSettled([
        saveEdit(txRepo, edited, before),
        reimbursements.link(w.workspaceId, back.id, dinner.id, w.userId),
      ]);
      expect(results.map(result => result.status).sort()).toEqual(['fulfilled', 'rejected']);
      const [kept, repaid] = [await reload(dinner.id), await reload(back.id)];
      // Never a €10 expense with €25 paid back.
      expect(repaid.reimbursementOfId === null || Number(kept.amount) === 40).toBe(true);
    }
  });

  // The order the row lock allows: the edit read the row, a link committed, then the edit saves.
  const editAfterLink = async (w: World, back: Transaction, dinnerId: string, edit: object) => {
    const edited = await txRepo.findOneOrFail({
      where: { id: back.id },
      relations: { category: true },
    });
    const before = { ...edited };
    await reimbursements.link(w.workspaceId, back.id, dinnerId, w.userId);
    Object.assign(edited, edit);
    const saved = await saveEdit(txRepo, edited, before);
    return { saved, before };
  };

  it('refuses a new amount on a repayment linked after the edit read it', async () => {
    const w = await world();
    const dinner = await expense(w, 40);
    const back = await repayment(w, 25, { categoryId: w.salaryId });

    await expect(
      editAfterLink(w, back, dinner.id, { amount: 60, credit: 60 }),
    ).rejects.toMatchObject({ response: { code: 'TRANSACTION_REIMBURSEMENT_LINKED_EDIT' } });
    const kept = await reload(back.id);
    expect([Number(kept.amount), kept.reimbursementOfId, kept.categoryId]).toEqual([
      25,
      dinner.id,
      w.restaurantsId,
    ]);
  });

  it('keeps a link made after the edit read the row when the edit is only a comment', async () => {
    const w = await world();
    const dinner = await expense(w, 40);
    const back = await repayment(w, 40, { categoryId: w.salaryId });

    const { before } = await editAfterLink(w, back, dinner.id, {
      comments: 'Friend One paid it all',
    });
    const [kept, paid] = [await reload(back.id), await reload(dinner.id)];
    // The edit's history entry starts from the linked row: no category change of its
    // own, so undoing the comment cannot put Salary back on a linked repayment.
    expect([before.categoryId, before.reimbursementOfId]).toEqual([w.restaurantsId, dinner.id]);
    expect(kept.comments).toBe('Friend One paid it all');
    expect(kept.reimbursementOfId).toBe(dinner.id);
    expect(kept.transferPairId).not.toBeNull();
    expect(kept.transferPairId).toBe(paid.transferPairId);
    expect(kept.categoryId).toBe(w.restaurantsId);
  });

  it('keeps the category an edit picks while a link commits, and the link', async () => {
    const w = await world();
    const dinner = await expense(w, 40);
    const back = await repayment(w, 15, { categoryId: w.salaryId });
    const { id: gifts } = await dataSource
      .getRepository(Category)
      .save({ workspaceId: w.workspaceId, userId: w.userId, name: 'Gifts', type: CategoryType.INCOME });

    // As editRow does: the picked id, without the loaded relation.
    await editAfterLink(w, back, dinner.id, { categoryId: gifts, category: undefined });
    const kept = await reload(back.id);
    expect([kept.categoryId, kept.reimbursementOfId]).toEqual([gifts, dinner.id]);
  });

  it('two repayments linked at the same moment cannot both pass the cost', async () => {
    const w = await world();
    const dinner = await expense(w, 40);
    const [one, two] = [await repayment(w, 25), await repayment(w, 25)];
    const results = await Promise.allSettled([
      reimbursements.link(w.workspaceId, one.id, dinner.id, w.userId),
      reimbursements.link(w.workspaceId, two.id, dinner.id, w.userId),
    ]);
    expect(results.map(result => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    const refused = results.find(result => result.status === 'rejected') as PromiseRejectedResult;
    expect(refused.reason).toMatchObject({ response: { code: 'TRANSACTION_REIMBURSEMENT_OVER_COST' } });
  });

  it('a linked repayment does not teach the payee the expense category', async () => {
    const w = await world();
    const dinner = await expense(w, 40);
    const back = await repayment(w, 15);
    await reimbursements.link(w.workspaceId, back.id, dinner.id, w.userId);
    const evidence = await onlyPayeeEvidence(
      txRepo.createQueryBuilder('t').where('t.id = :id', { id: back.id }),
      't',
    ).getCount();
    expect(evidence).toBe(0);
  });

  it('offers an old expense still owed first, and never another member’s private one', async () => {
    const w = await world();
    const otherUser = await dataSource.getRepository(User).save(
      dataSource.getRepository(User).create({
        email: `repay-${randomUUID()}@example.com`,
        passwordHash: 'x',
        name: 'Member Two',
        workspaceId: w.workspaceId,
      }),
    );
    const otherMember = await dataSource
      .getRepository(WorkspaceMember)
      .save({ workspaceId: w.workspaceId, userId: otherUser.id, role: WorkspaceRole.MEMBER });

    const longAgo = new Date(now.getTime() - 120 * 86_400_000);
    const loan = await expense(w, 300, { transactionDate: longAgo, counterpartyName: 'Friend One' });
    await owedToMe.set(w.workspaceId, loan.id, 'Friend One', 300);
    // Nearer in amount and date, as the picker ranks: still after the debt.
    const nearer = await expense(w, 101, { transactionDate: new Date(EARLIER_DAY) });
    const hidden = await expense(w, 100, {
      isPrivate: true,
      ownerMemberId: otherMember.id,
      transactionDate: new Date(EARLIER_DAY),
    });
    const back = await repayment(w, 100);

    const offered = await reimbursements.candidates(w.workspaceId, back.id, w.memberId);
    expect(offered[0]).toMatchObject({ id: loan.id, owed: true });
    expect(offered.map(candidate => candidate.id)).toContain(nearer.id);
    expect(offered.find(candidate => candidate.id === nearer.id)?.owed).toBe(false);
    expect(offered.map(candidate => candidate.id)).not.toContain(hidden.id);
    expect(offered.filter(candidate => candidate.id === loan.id)).toHaveLength(1);

    // Its owner sees it.
    const asOwner = await reimbursements.candidates(w.workspaceId, back.id, otherMember.id);
    expect(asOwner.map(candidate => candidate.id)).toContain(hidden.id);
  });

  it('asks the planner little for the check on the repaid expense', async () => {
    // The estimate decides when Postgres compiles a query (jit_above_cost): a
    // year of a busy workspace, a few hundred repayments linked.
    const w = await world();
    await dataSource.query(
      `INSERT INTO transactions (workspace_id, transaction_date, counterparty_name, payment_purpose,
                                 currency, transaction_type, amount, debit, is_verified)
       SELECT $1, date '2025-01-01' + (g % 365), 'ACME Store', 'Purchase', 'EUR', 'expense', 5, 5, true
         FROM generate_series(1, 20000) g`,
      [w.workspaceId],
    );
    await dataSource.query(
      `INSERT INTO transactions (workspace_id, transaction_date, counterparty_name, payment_purpose,
                                 currency, transaction_type, amount, credit, is_verified, reimbursement_of_id)
       SELECT $1, transaction_date + 3, 'Friend One', 'Back', 'EUR', 'income', 2, 2, true, id
         FROM transactions WHERE workspace_id = $1 ORDER BY id LIMIT 300`,
      [w.workspaceId],
    );
    await dataSource.query('ANALYZE transactions');
    const cost = async (where: string) => {
      const [{ 'QUERY PLAN': plan }] = await dataSource.query(
        `EXPLAIN (FORMAT JSON) SELECT sum(t.amount) FROM transactions t
          WHERE t.workspace_id = $1 AND t.transaction_date BETWEEN '2025-01-01' AND '2025-12-31' AND ${where}`,
        [w.workspaceId],
      );
      return plan[0].Plan['Total Cost'] as number;
    };
    // A list built once per query over the linked rows (`hashed SubPlan`), probed per row:
    // what it adds grows with the repayments, not with the 20 000 rows of the year. About
    // four planner units each, the price of looking the expense up: checking its statement
    // or bill by subqueries cost ~25 per link and took the dashboard past jit_above_cost at
    // about 2,000 links in the database.
    const [{ 'QUERY PLAN': plan }] = await dataSource.query(
      `EXPLAIN (FORMAT JSON) SELECT 1 FROM transactions t WHERE t.workspace_id = $1 AND ${repaidExpenseCountsSql('t')}`,
      [w.workspaceId],
    );
    expect(JSON.stringify(plan)).toMatch(/NOT \(hashed SubPlan \d+\)/);
    const added =
      (await cost(`${countedSql('t')} AND ${repaidExpenseCountsSql('t')}`)) -
      (await cost(countedSql('t')));
    expect(added).toBeLessThan(10 * 300);
  });
});
