/**
 * Integration test — the money invariant behind split transactions.
 *
 * `TransactionsService.split()` mutates the original row into part 0 and inserts
 * N-1 siblings sharing a `split_group_id`. There is no parent row. The whole
 * feature rests on one claim: because the parts sum to the original amount and
 * inherit `statement_id`, NO money aggregate anywhere changes — which is why
 * balance, dashboard, reports and budgets needed zero changes.
 *
 * Unit tests with mocked repositories cannot prove that claim: the failure mode
 * is a real SQL aggregate double-counting or dropping rows. So this test runs the
 * real services against a real Postgres schema built by the real migrations.
 * Nothing that touches money is mocked — only the non-DB collaborators
 * (audit sink, cache, notifications, FX, classification), and every amount here
 * is KZT so the FX stub is never consulted for a conversion.
 *
 * The database is a scratch database created next to DATABASE_URL and dropped
 * afterwards, so the developer's dev data is never touched.
 */
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Test, type TestingModule } from '@nestjs/testing';
import { Client } from 'pg';
import { DataSource, type Repository } from 'typeorm';

import * as entityIndex from '../../src/entities';
import {
  BankName,
  Budget,
  BudgetPeriodType,
  Category,
  CategoryType,
  FileType,
  Statement,
  StatementStatus,
  Tag,
  Transaction,
  TransactionType,
  User,
  Wallet,
  Workspace,
  WorkspaceMember,
  WorkspaceRole,
} from '../../src/entities';
import { AuditService } from '../../src/modules/audit/audit.service';
import { BalanceService } from '../../src/modules/balance/balance.service';
import { BudgetWithinLimitService } from '../../src/modules/budgets/budget-within-limit.service';
import { BudgetsService } from '../../src/modules/budgets/budgets.service';
import { ClassificationService } from '../../src/modules/classification/services/classification.service';
import { DashboardService } from '../../src/modules/dashboard/dashboard.service';
import { ExchangeRatesService } from '../../src/modules/exchange-rates/exchange-rates.service';
import { NotificationsService } from '../../src/modules/notifications/notifications.service';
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
import { TagSummaryService } from '../../src/modules/tags/tag-summary.service';
import { TransactionsService } from '../../src/modules/transactions/transactions.service';
import { TaxAssignmentService } from '@/modules/tax/tax-assignment.service';
import { WorkspaceCurrencyService } from '../../src/modules/workspaces/workspace-currency.service';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_split_invariant_${process.pid}`;

function scratchUrl(database: string): string {
  const url = new URL(BASE_URL);
  url.pathname = `/${database}`;
  return url.toString();
}

/** Entity classes only — the barrel also re-exports enums, which are plain objects. */
const ENTITIES = Object.values(entityIndex).filter(
  (value): value is Function => typeof value === 'function',
);

/**
 * The real migrations, loaded by hand rather than by glob: TypeORM's glob loader
 * bypasses Jest's transform, so a `src/migrations/*.ts` pattern cannot be required
 * from inside a Jest worker.
 */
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

/** Numbers come back from `decimal` columns as strings; normalise before comparing. */
const num = (value: unknown): number => Number(value);

describe('split() preserves every money aggregate (real Postgres)', () => {
  vi.setConfig({ testTimeout: 180_000 });

  let dataSource: DataSource;
  let moduleRef: TestingModule;

  let transactionsService: TransactionsService;
  let balanceService: BalanceService;
  let dashboardService: DashboardService;
  let budgetsService: BudgetsService;
  let reportsService: ReportsService;
  let tagSummaryService: TagSummaryService;

  let txRepo: Repository<Transaction>;

  let workspaceId: string;
  let userId: string;
  let statementId: string;
  let foodCategoryId: string;
  let travelCategoryId: string;
  let targetTransactionId: string;

  // Everything is dated inside the current calendar month: BudgetsService computes
  // a MONTHLY budget's period from `new Date()`, so transactions outside it would
  // score zero spending and the budget assertions would be vacuous.
  const today = new Date();
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
  const txDate = new Date(today.getFullYear(), today.getMonth(), Math.min(today.getDate(), 28));
  const windowStart = monthStart;
  const windowEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0);
  const isoDay = (date: Date) => date.toISOString().slice(0, 10);

  /** Aggregates read straight out of the real services, in one shot. */
  type Capture = {
    balanceSheet: unknown;
    snapshot: unknown;
    budgetSpendTotal: number;
    budgetSpendByCategory: Record<string, number>;
    reportTotals: { income: number; expense: number; net: number };
    reportCategories: Array<{ name: string; amount: number }>;
  };

  async function capture(): Promise<Capture> {
    const balanceSheet = await balanceService.getBalanceSheet(workspaceId, isoDay(windowEnd));
    // getSnapshot is private but is the exact unit of money the dashboard renders;
    // reaching it directly keeps the assertion on numbers rather than on the whole
    // dashboard payload, which carries ids and timestamps that legitimately move.
    const snapshot = await (
      dashboardService as unknown as {
        getSnapshot: (w: string, since: Date, end: Date) => Promise<unknown>;
      }
    ).getSnapshot(workspaceId, windowStart, windowEnd);

    const budgets = await budgetsService.findAll(workspaceId);
    const budgetSpendByCategory: Record<string, number> = {};
    let budgetSpendTotal = 0;
    for (const budget of budgets) {
      budgetSpendByCategory[budget.name] = budget.spentAmount;
      budgetSpendTotal += budget.spentAmount;
    }

    const report = await reportsService.getTopCategoriesReport(workspaceId, {
      dateFrom: isoDay(windowStart),
      dateTo: isoDay(windowEnd),
    } as never);

    return {
      balanceSheet,
      snapshot,
      budgetSpendTotal: Math.round(budgetSpendTotal * 100) / 100,
      budgetSpendByCategory,
      reportTotals: {
        income: report.totals.income,
        expense: report.totals.expense,
        net: report.totals.net,
      },
      reportCategories: report.categories
        .map(category => ({ name: category.name, amount: category.amount }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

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

    const auditStub = { createEvent: vi.fn().mockResolvedValue(undefined) };
    const cacheStub = {
      get: vi.fn().mockResolvedValue(undefined),
      set: vi.fn().mockResolvedValue(undefined),
      del: vi.fn().mockResolvedValue(undefined),
    };
    // Single-currency fixture: every row is KZT, so getRate is never reached.
    // Made to throw rather than return 1 so a silent conversion cannot hide here.
    const exchangeStub = {
      getRate: vi.fn(() => {
        throw new Error('unexpected FX conversion in a single-currency fixture');
      }),
      // The dashboard lists currencies without a rate; a KZT-only fixture has none.
      coverageForWorkspace: vi.fn(async () => []),
    };

    moduleRef = await Test.createTestingModule({
      providers: [
        TransactionsService,
        BalanceService,
        DashboardService,
        BudgetsService,
        BudgetWithinLimitService,
        WorkspaceCurrencyService,
        ReportsService,
        TopCategoriesReport,
        TemplateReportRowsLoader,
        TagSummaryService,
        { provide: TaxAssignmentService, useValue: { resolve: vi.fn(async () => ({ taxRateId: null, taxRuleId: null, taxSource: null, taxAmount: null, taxNetAmount: null, taxReverseCharge: false })) } },
        { provide: AuditService, useValue: auditStub },
        { provide: CACHE_MANAGER, useValue: cacheStub },
        { provide: ExchangeRatesService, useValue: exchangeStub },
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
        { provide: ClassificationService, useValue: {} },
        { provide: NotificationsService, useValue: { create: vi.fn() } },
        { provide: EventEmitter2, useValue: { emit: vi.fn() } },
        ...ENTITIES.map(entity => ({
          provide: getRepositoryToken(entity),
          useValue: dataSource.getRepository(entity),
        })),
      ],
    }).compile();

    transactionsService = moduleRef.get(TransactionsService);
    balanceService = moduleRef.get(BalanceService);
    dashboardService = moduleRef.get(DashboardService);
    budgetsService = moduleRef.get(BudgetsService);
    reportsService = moduleRef.get(ReportsService);
    tagSummaryService = moduleRef.get(TagSummaryService);
    txRepo = dataSource.getRepository(Transaction);

    // ---- seed --------------------------------------------------------------
    const workspace = await dataSource
      .getRepository(Workspace)
      .save(dataSource.getRepository(Workspace).create({ name: 'Split WS', currency: 'KZT' }));
    workspaceId = workspace.id;

    const user = await dataSource.getRepository(User).save(
      dataSource.getRepository(User).create({
        email: `split-${randomUUID()}@example.com`,
        passwordHash: 'x',
        name: 'Split Tester',
        workspaceId,
      }),
    );
    userId = user.id;

    await dataSource.getRepository(Workspace).update(workspaceId, { ownerId: userId });
    await dataSource.getRepository(WorkspaceMember).save(
      dataSource
        .getRepository(WorkspaceMember)
        .create({ workspaceId, userId, role: WorkspaceRole.OWNER }),
    );

    const wallet = await dataSource.getRepository(Wallet).save(
      dataSource.getRepository(Wallet).create({
        userId,
        workspaceId,
        name: 'Main',
        currency: 'KZT',
        initialBalance: 100000,
        isActive: true,
      }),
    );

    const statement = await dataSource.getRepository(Statement).save(
      dataSource.getRepository(Statement).create({
        userId,
        workspaceId,
        fileName: 'split.pdf',
        filePath: '/tmp/split.pdf',
        fileType: FileType.PDF,
        fileSize: 1,
        fileHash: randomUUID(),
        bankName: BankName.OTHER,
        status: StatementStatus.COMPLETED,
        currency: 'KZT',
        totalTransactions: 4,
      }),
    );
    statementId = statement.id;

    const categoryRepo = dataSource.getRepository(Category);
    const food = await categoryRepo.save(
      categoryRepo.create({ workspaceId, userId, name: 'Food', type: CategoryType.EXPENSE }),
    );
    const travel = await categoryRepo.save(
      categoryRepo.create({ workspaceId, userId, name: 'Travel', type: CategoryType.EXPENSE }),
    );
    foodCategoryId = food.id;
    travelCategoryId = travel.id;

    const expense = (
      amount: number,
      categoryId: string | null,
      counterparty: string,
    ): Partial<Transaction> => ({
      workspaceId,
      statementId,
      walletId: wallet.id,
      transactionDate: txDate,
      counterpartyName: counterparty,
      paymentPurpose: counterparty,
      transactionType: TransactionType.EXPENSE,
      amount,
      debit: amount,
      credit: null,
      currency: 'KZT',
      // Only confirmed rows count in any aggregate.
      isVerified: true,
      categoryId,
    });

    const target = await txRepo.save(txRepo.create(expense(12000, foodCategoryId, 'Grocer')));
    targetTransactionId = target.id;
    await txRepo.save(txRepo.create(expense(3000, travelCategoryId, 'Taxi')));
    await txRepo.save(txRepo.create(expense(500, null, 'Kiosk')));
    await txRepo.save(
      txRepo.create({
        workspaceId,
        statementId,
        walletId: wallet.id,
        transactionDate: txDate,
        counterpartyName: 'Employer',
        paymentPurpose: 'Salary',
        transactionType: TransactionType.INCOME,
        amount: 50000,
        debit: null,
        credit: 50000,
        currency: 'KZT',
        isVerified: true,
      }),
    );

    const budgetRepo = dataSource.getRepository(Budget);
    await budgetRepo.save(
      budgetRepo.create({
        workspaceId,
        categoryId: foodCategoryId,
        name: 'Food budget',
        limitAmount: 40000,
        currency: 'KZT',
        periodType: BudgetPeriodType.MONTHLY,
        currentPeriodStart: monthStart,
        createdById: userId,
      }),
    );
    await budgetRepo.save(
      budgetRepo.create({
        workspaceId,
        categoryId: travelCategoryId,
        name: 'Travel budget',
        limitAmount: 40000,
        currency: 'KZT',
        periodType: BudgetPeriodType.MONTHLY,
        currentPeriodStart: monthStart,
        createdById: userId,
      }),
    );
  });

  afterAll(async () => {
    if (moduleRef) {
      await moduleRef.close();
    }
    if (dataSource?.isInitialized) {
      await dataSource.destroy();
    }
    const admin = new Client({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  });

  it('leaves balance, dashboard, budgets and reports totals identical across a split', async () => {
    const before = await capture();
    const rowCountBefore = await txRepo.count({ where: { workspaceId } });

    // Sanity: the fixture must actually put money where the assertions look, or a
    // passing test below would prove nothing.
    expect(before.budgetSpendTotal).toBe(15000);
    expect(before.reportTotals.expense).toBe(15500);
    expect(before.reportTotals.income).toBe(50000);

    const parts = await transactionsService.split(targetTransactionId, workspaceId, userId, {
      parts: [
        { amount: 8000, categoryId: foodCategoryId },
        { amount: 4000, categoryId: travelCategoryId },
      ],
    });
    expect(parts).toHaveLength(2);

    const after = await capture();

    // Whole-object equality: the point is to catch an aggregate nobody thought of,
    // not the three numbers we happened to predict.
    expect(after.balanceSheet).toEqual(before.balanceSheet);
    expect(after.snapshot).toEqual(before.snapshot);
    expect(after.reportTotals).toEqual(before.reportTotals);
    expect(after.budgetSpendTotal).toBe(before.budgetSpendTotal);

    // The split moved money between categories, so the breakdowns MUST differ —
    // otherwise the split silently did nothing and the equalities above are trivial.
    expect(after.budgetSpendByCategory).toEqual({
      'Food budget': 8000, // the 12000 Food charge is now only its 8000 part
      'Travel budget': 7000, // the untouched 3000 Taxi plus the 4000 part
    });
    expect(after.budgetSpendByCategory).not.toEqual(before.budgetSpendByCategory);
    expect(after.reportCategories).not.toEqual(before.reportCategories);

    // One extra row exists, and it is the sibling.
    expect(await txRepo.count({ where: { workspaceId } })).toBe(rowCountBefore + 1);
  });

  it('gives every split part a non-null statementId so the dashboard innerJoin still sees it', async () => {
    // DashboardService joins `innerJoin('t.statement', 's')`. A part with a NULL
    // statement_id would vanish from every dashboard figure while still showing up
    // in reports, which leftJoin. This is the trap that check exists for.
    const group = await transactionsService.getSplitParts(targetTransactionId, workspaceId);
    expect(group).toHaveLength(2);
    for (const part of group) {
      expect(part.statementId).toBe(statementId);
      expect(part.splitGroupId).toEqual(expect.any(String));
    }
  });

  it('restores the exact pre-split row and every aggregate on unsplit', async () => {
    // Fresh group so this case does not depend on the ordering of the ones above.
    const original = await txRepo.findOneByOrFail({
      workspaceId,
      counterpartyName: 'Taxi',
    });
    const beforeRow = {
      amount: num(original.amount),
      debit: num(original.debit),
      credit: original.credit,
      transactionType: original.transactionType,
    };
    const before = await capture();
    const rowCountBefore = await txRepo.count({ where: { workspaceId } });

    // No per-part categoryId: unsplit's survivor keeps part 0's category, which is
    // a documented one-way loss when part 0 was re-categorised. Letting both parts
    // inherit the row's own category keeps this case about the money, which IS
    // meant to round-trip exactly.
    await transactionsService.split(original.id, workspaceId, userId, {
      parts: [{ amount: 1000 }, { amount: 2000 }],
    });
    await transactionsService.unsplit(original.id, workspaceId, userId);

    const restored = await txRepo.findOneByOrFail({ id: original.id });
    expect({
      amount: num(restored.amount),
      debit: num(restored.debit),
      credit: restored.credit,
      transactionType: restored.transactionType,
    }).toEqual(beforeRow);
    expect(restored.splitGroupId).toBeNull();
    expect(restored.splitIndex).toBeNull();

    expect(await txRepo.count({ where: { workspaceId } })).toBe(rowCountBefore);

    const after = await capture();
    expect(after.balanceSheet).toEqual(before.balanceSheet);
    expect(after.snapshot).toEqual(before.snapshot);
    expect(after.reportTotals).toEqual(before.reportTotals);
    expect(after.budgetSpendTotal).toBe(before.budgetSpendTotal);
    // Round trip: the per-category breakdown comes back too, because unsplit's
    // survivor is part 0, which kept the original category here.
    expect(after.budgetSpendByCategory).toEqual(before.budgetSpendByCategory);
  });

  it('keeps every part of a row left out of budgets out of budgets and reports', async () => {
    const original = await txRepo.findOneByOrFail({ workspaceId, counterpartyName: 'Taxi' });
    await txRepo.update({ id: original.id }, { excludedFromBudgets: true });
    const before = await capture();

    await transactionsService.split(original.id, workspaceId, userId, {
      parts: [{ amount: 1000 }, { amount: 2000 }],
    });

    const group = await transactionsService.getSplitParts(original.id, workspaceId);
    expect(group.map(part => part.excludedFromBudgets)).toEqual([true, true]);
    const after = await capture();
    expect(after.budgetSpendTotal).toBe(before.budgetSpendTotal);
    expect(after.reportTotals).toEqual(before.reportTotals);
    expect(after.balanceSheet).toEqual(before.balanceSheet);
  });

  it('keeps the tags on every part through split and unsplit (#1852)', async () => {
    const amount = 9000;
    const partAmounts = [2000, 3000, 4000];
    const { id: _id, ...base } = await txRepo.findOneByOrFail({ id: targetTransactionId });
    const row = await txRepo.save(
      txRepo.create({
        ...base,
        counterpartyName: 'ACME Travel',
        paymentPurpose: 'ACME Travel',
        amount,
        debit: amount,
        splitGroupId: null,
        splitIndex: null,
        fingerprint: null,
      }),
    );
    const tagRepo = dataSource.getRepository(Tag);
    const trip = await tagRepo.save(tagRepo.create({ workspaceId, userId, name: 'Trip' }));
    const work = await tagRepo.save(tagRepo.create({ workspaceId, userId, name: 'Work' }));
    const tagRow = (transactionId: string, tagId: string) =>
      dataSource.query('INSERT INTO transaction_tags (transaction_id, tag_id) VALUES ($1, $2)', [
        transactionId,
        tagId,
      ]);
    const tagIdsOf = async (transactionId: string): Promise<string[]> =>
      (
        await dataSource.query(
          'SELECT tag_id FROM transaction_tags WHERE transaction_id = $1 ORDER BY tag_id',
          [transactionId],
        )
      ).map((link: { tag_id: string }) => link.tag_id);
    const tripSpent = async () =>
      (await tagSummaryService.summary(workspaceId, trip.id, null)).spent;

    await tagRow(row.id, trip.id);
    // Sanity: the tag counts the whole row before anything is split.
    expect(await tripSpent()).toBe(amount);

    await transactionsService.split(row.id, workspaceId, userId, {
      parts: partAmounts.map(partAmount => ({ amount: partAmount })),
    });
    const parts = await transactionsService.getSplitParts(row.id, workspaceId);
    expect(parts.map(part => num(part.amount))).toEqual(partAmounts);
    for (const part of parts) {
      expect(await tagIdsOf(part.id)).toEqual([trip.id]);
    }
    // The tag's total still holds every part's money, not only part 0's.
    expect(await tripSpent()).toBe(amount);

    const second = parts[1];
    if (!second) throw new Error('expected a second part');
    await tagRow(second.id, work.id);

    await transactionsService.unsplit(row.id, workspaceId, userId);
    expect(await tagIdsOf(row.id)).toEqual([trip.id, work.id].sort());
    expect(await tripSpent()).toBe(amount);
  });

  it("splits and rejoins a row with no currency in the workspace's three digits", async () => {
    await dataSource.getRepository(Workspace).update({ id: workspaceId }, { currency: 'KWD' });
    const { id: _id, ...base } = await txRepo.findOneByOrFail({ id: targetTransactionId });
    const row = await txRepo.save(
      txRepo.create({
        ...base,
        currency: '',
        amount: 3.345,
        debit: 3.345,
        splitGroupId: null,
        splitIndex: null,
        fingerprint: null,
      }),
    );

    await transactionsService.split(row.id, workspaceId, userId, {
      parts: [{ amount: 2.111 }, { amount: 1.234 }],
    });
    const parts = await transactionsService.getSplitParts(row.id, workspaceId);
    expect(parts.map(part => num(part.amount))).toEqual([2.111, 1.234]);

    await transactionsService.unsplit(row.id, workspaceId, userId);
    expect(num((await txRepo.findOneByOrFail({ id: row.id })).amount)).toBe(3.345);
  });
});
