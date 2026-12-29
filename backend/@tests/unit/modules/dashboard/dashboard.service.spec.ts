import { noteLeftOutRate, noteMissingRate } from '../../../../src/common/utils/currency.util';
import {
  PRIVACY_VIEWER_PARAM,
  readablePrivateSql,
} from '../../../../src/common/utils/transaction-privacy.util';
import type { Mock } from 'vitest';
import { Between, In, IsNull, MoreThanOrEqual } from 'typeorm';
import { LoanTerms } from '../../../../src/entities/loan-terms.entity';
import { Payable, PayableStatus } from '../../../../src/entities/payable.entity';
import { ReceiptSource, ReceiptStatus } from '../../../../src/entities/receipt.entity';
import { BankName, StatementStatus } from '../../../../src/entities/statement.entity';
import { TransactionType } from '../../../../src/entities/transaction.entity';
import { WorkspaceRole } from '../../../../src/entities/workspace-member.entity';
import {
  rowAwaitingCategorySql,
  UNCATEGORIZED_SQL_PARAMS,
} from '../../../../src/modules/categories/uncategorized-category';
import { CashFlowEntriesService } from '../../../../src/modules/dashboard/cash-flow-entries.service';
import { DashboardService } from '../../../../src/modules/dashboard/dashboard.service';
import { buildSchedule, projectSchedule } from '../../../../src/modules/loans/engine/loan-plan';
import { planInputOf } from '../../../../src/modules/loans/loan-plan-input';

const createRepoMock = () =>
  ({
    count: vi.fn(),
    find: vi.fn(),
    findOne: vi.fn(),
    createQueryBuilder: vi.fn(),
  }) as any;

const createQueryBuilderMock = (result: unknown) => ({
  select: vi.fn().mockReturnThis(),
  addSelect: vi.fn().mockReturnThis(),
  where: vi.fn().mockReturnThis(),
  withDeleted: vi.fn().mockReturnThis(),
  andWhere: vi.fn().mockReturnThis(),
  innerJoin: vi.fn().mockReturnThis(),
  leftJoin: vi.fn().mockReturnThis(),
  leftJoinAndSelect: vi.fn().mockReturnThis(),
  groupBy: vi.fn().mockReturnThis(),
  addGroupBy: vi.fn().mockReturnThis(),
  orderBy: vi.fn().mockReturnThis(),
  addOrderBy: vi.fn().mockReturnThis(),
  take: vi.fn().mockReturnThis(),
  limit: vi.fn().mockReturnThis(),
  setParameter: vi.fn().mockReturnThis(),
  getRawOne: vi.fn().mockResolvedValue(result),
  getRawMany: vi.fn().mockResolvedValue(result),
  getCount: vi.fn().mockResolvedValue(result),
  getMany: vi.fn().mockResolvedValue(result),
});

// The workspace's days are UTC here, whatever zone the machine is in: its window is local midnight
// of the UTC day the date falls on.
const createExpectedWindow = (days: number, targetDate: string | Date) => {
  const endDate = new Date(`${new Date(targetDate).toISOString().slice(0, 10)}T00:00:00`);
  endDate.setHours(23, 59, 59, 999);

  const since = new Date(endDate);
  since.setDate(since.getDate() - days);
  since.setHours(0, 0, 0, 0);

  return { since, endDate };
};

const createExpectedMonthWindow = (targetDate: string | Date) => {
  const anchor = new Date(targetDate);
  const since = new Date(anchor.getFullYear(), anchor.getMonth(), 1, 0, 0, 0, 0);
  const endDate = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0, 23, 59, 59, 999);
  return { since, endDate };
};

const formatDateOnly = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

describe('DashboardService', () => {
  let service: DashboardService;
  const transactionRepo = createRepoMock();
  // Raw queries: the account count for the opening balance (none unless a test says so).
  (transactionRepo as any).query = vi.fn(async () => [{ count: 0 }]);
  // The rows booked to no account, what the all-accounts balance adds to the accounts' own.
  const mockHeld = (unassigned: Array<{ currency: string; balance: string }>) =>
    (transactionRepo as any).query.mockImplementation(async (sql: string) => {
      if (/t\.wallet_id IS NULL/.test(sql)) return unassigned;
      return /COUNT\(\*\)/.test(sql) ? [{ count: 0 }] : [];
    });
  const statementRepo = createRepoMock();
  const payableRepo = createRepoMock();
  // Raw queries: the newest bill of each repeating series (none unless a test says so).
  payableRepo.query = vi.fn(async () => []);
  // Loan terms, accounts and bills read through the manager: none unless a test says so.
  const noLoans = () => ({ getRepository: () => ({ find: vi.fn(async () => []) }) });
  const walletRepo = createRepoMock();
  const receiptRepo = createRepoMock();
  const memberRepo = createRepoMock();
  const workspaceRepo = createRepoMock();
  const subscriptionRepo = createRepoMock();
  // A subscription's linked payments, read through the repository's manager.
  const chargeRepo = { find: vi.fn(async (): Promise<unknown[]> => []) };
  Object.assign(subscriptionRepo, { manager: { getRepository: () => chargeRepo } });
  const exchangeRatesService = {
    getRate: vi.fn(),
    getRateOrNull: vi.fn(),
    coverageForWorkspace: vi.fn(async () => []),
  };
  const budgetsService = { withinLimitSpending: vi.fn() };

  beforeEach(() => {
    vi.resetAllMocks();
    workspaceRepo.findOne.mockResolvedValue({ currency: 'KZT' });
    exchangeRatesService.getRate.mockResolvedValue(1);
    exchangeRatesService.getRateOrNull.mockResolvedValue(1);
    mockHeld([]);
    budgetsService.withinLimitSpending.mockResolvedValue([]);
    payableRepo.manager = noLoans();
    service = new DashboardService(
      transactionRepo,
      statementRepo,
      payableRepo,
      receiptRepo,
      memberRepo,
      workspaceRepo,
      subscriptionRepo,
      exchangeRatesService as any,
      budgetsService as any,
    );
  });

  it('getDashboard returns correct shape with topMerchants and topCategories', async () => {
    const snapshot = {
      totalBalance: 1000,
      income30d: 200,
      expense30d: 50,
      netFlow30d: 150,
      totalPayable: 75,
      totalOverdue: 10,
      currency: 'USD',
      missingRates: [],
      notCountedRates: [],
    };
    const actions = [{ type: 'statements_pending_review', count: 2, label: '2', href: '/x' }];
    const cashFlow = [{ date: '2026-02-01', income: 100, expense: 40 }];
    const topMerchants = [{ name: 'Kaspi', amount: 50000, count: 10 }];
    const topCategories = [{ id: 'cat-1', name: 'Utilities', amount: 30000, count: 5 }];
    const recentTransactions = [
      {
        id: 'tx-1',
        description: 'Kaspi Zolotoy',
        amount: -5000,
        currency: 'USD',
        date: '2026-02-01',
        account: 'Kaspi •••• 4821',
        categoryId: 'cat-1',
        categoryName: 'Utilities',
        categoryColor: '#0584C7',
        categoryIcon: null,
      },
    ];
    const dataHealth = {
      uncategorizedTransactions: 0,
      statementsWithErrors: 0,
      statementsPendingReview: 0,
      statementsPendingSubmit: 0,
      receiptsPendingReview: 0,
      unapprovedCash: 0,
      lastUploadDate: null,
      hasData: false,
      parsingWarnings: 0,
    };

    vi.spyOn(service as any, 'getSnapshot').mockResolvedValue(snapshot);
    vi.spyOn(service as any, 'getActions').mockResolvedValue(actions);
    vi.spyOn(service as any, 'getCashFlow').mockResolvedValue(cashFlow);
    vi.spyOn(service as any, 'getTopMerchants').mockResolvedValue(topMerchants);
    vi.spyOn(service as any, 'getTopCategories').mockResolvedValue(topCategories);
    vi.spyOn(service as any, 'getRecentTransactions').mockResolvedValue(recentTransactions);
    vi.spyOn(service as any, 'getMemberRole').mockResolvedValue('admin');
    vi.spyOn(service as any, 'getDataHealth').mockResolvedValue(dataHealth);

    const result = await service.getDashboard('user-1', 'ws-1', '30d');

    expect(result).toEqual({
      snapshot,
      actions,
      cashFlow,
      topMerchants,
      topCategories,
      recentTransactions,
      role: 'admin',
      range: '30d',
      dataHealth,
    });
    expect((service as any).getSnapshot).toHaveBeenCalledWith(
      'ws-1',
      expect.any(Date),
      expect.any(Date),
    );
    expect((service as any).getTopMerchants).toHaveBeenCalledWith(
      'ws-1',
      expect.any(Date),
      expect.any(Date),
      null,
    );
    expect((service as any).getTopCategories).toHaveBeenCalledWith(
      'ws-1',
      expect.any(Date),
      expect.any(Date),
    );
  });

  it('getDashboard uses 7-day window for range=7d', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-19T12:00:00Z'));

    vi.spyOn(service as any, 'getSnapshot').mockResolvedValue({ missingRates: [] } as any);
    vi.spyOn(service as any, 'getActions').mockResolvedValue([]);
    vi.spyOn(service as any, 'getCashFlow').mockResolvedValue([]);
    vi.spyOn(service as any, 'getTopMerchants').mockResolvedValue([]);
    vi.spyOn(service as any, 'getTopCategories').mockResolvedValue([]);
    vi.spyOn(service as any, 'getRecentTransactions').mockResolvedValue([]);
    vi.spyOn(service as any, 'getMemberRole').mockResolvedValue('member');
    vi.spyOn(service as any, 'getDataHealth').mockResolvedValue({} as any);

    await service.getDashboard('user-1', 'ws-1', '7d');

    const snapshotCall = (service as any).getSnapshot.mock.calls[0];
    const expectedWindow = createExpectedWindow(7, '2026-03-19T12:00:00Z');
    expect(snapshotCall[1]).toEqual(expectedWindow.since);
    expect(snapshotCall[2]).toEqual(expectedWindow.endDate);

    vi.useRealTimers();
  });

  it('getDashboard uses 90-day window for range=90d', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-19T12:00:00Z'));

    vi.spyOn(service as any, 'getSnapshot').mockResolvedValue({ missingRates: [] } as any);
    vi.spyOn(service as any, 'getActions').mockResolvedValue([]);
    vi.spyOn(service as any, 'getCashFlow').mockResolvedValue([]);
    vi.spyOn(service as any, 'getTopMerchants').mockResolvedValue([]);
    vi.spyOn(service as any, 'getTopCategories').mockResolvedValue([]);
    vi.spyOn(service as any, 'getRecentTransactions').mockResolvedValue([]);
    vi.spyOn(service as any, 'getMemberRole').mockResolvedValue('member');
    vi.spyOn(service as any, 'getDataHealth').mockResolvedValue({} as any);

    await service.getDashboard('user-1', 'ws-1', '90d');

    const snapshotCall = (service as any).getSnapshot.mock.calls[0];
    const expectedWindow = createExpectedWindow(90, '2026-03-19T12:00:00Z');
    expect(snapshotCall[1]).toEqual(expectedWindow.since);
    expect(snapshotCall[2]).toEqual(expectedWindow.endDate);

    vi.useRealTimers();
  });

  it('getDashboard uses the calendar month window for range=month', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-19T12:00:00Z'));

    vi.spyOn(service as any, 'getSnapshot').mockResolvedValue({ missingRates: [] } as any);
    vi.spyOn(service as any, 'getActions').mockResolvedValue([]);
    vi.spyOn(service as any, 'getCashFlow').mockResolvedValue([]);
    vi.spyOn(service as any, 'getTopMerchants').mockResolvedValue([]);
    vi.spyOn(service as any, 'getTopCategories').mockResolvedValue([]);
    vi.spyOn(service as any, 'getRecentTransactions').mockResolvedValue([]);
    vi.spyOn(service as any, 'getMemberRole').mockResolvedValue('member');
    vi.spyOn(service as any, 'getDataHealth').mockResolvedValue({} as any);

    await service.getDashboard('user-1', 'ws-1', 'month');

    const snapshotCall = (service as any).getSnapshot.mock.calls[0];
    const expectedWindow = createExpectedMonthWindow('2026-03-19T12:00:00Z');
    expect(snapshotCall[1]).toEqual(expectedWindow.since);
    expect(snapshotCall[2]).toEqual(expectedWindow.endDate);

    // A calendar month is always under 90 days, so cash flow buckets stay daily.
    expect((service as any).getCashFlow).toHaveBeenCalledWith(
      'ws-1',
      expectedWindow.since,
      expectedWindow.endDate,
      31,
    );

    vi.useRealTimers();
  });

  it('getDashboard resolves an explicit date=YYYY-MM-DD to that date’s calendar month', async () => {
    vi.spyOn(service as any, 'getSnapshot').mockResolvedValue({ missingRates: [] } as any);
    vi.spyOn(service as any, 'getActions').mockResolvedValue([]);
    vi.spyOn(service as any, 'getCashFlow').mockResolvedValue([]);
    vi.spyOn(service as any, 'getTopMerchants').mockResolvedValue([]);
    vi.spyOn(service as any, 'getTopCategories').mockResolvedValue([]);
    vi.spyOn(service as any, 'getRecentTransactions').mockResolvedValue([]);
    vi.spyOn(service as any, 'getMemberRole').mockResolvedValue('member');
    vi.spyOn(service as any, 'getDataHealth').mockResolvedValue({} as any);

    await service.getDashboard('user-1', 'ws-1', 'month', '2026-02-15');

    const snapshotCall = (service as any).getSnapshot.mock.calls[0];
    const expectedWindow = createExpectedMonthWindow('2026-02-15');
    expect(snapshotCall[1]).toEqual(expectedWindow.since);
    expect(snapshotCall[2]).toEqual(expectedWindow.endDate);
    expect((service as any).getCashFlow).toHaveBeenCalledWith(
      'ws-1',
      expectedWindow.since,
      expectedWindow.endDate,
      28,
    );
  });

  it('getDashboard auto-shifts to the latest transaction’s month when the current month is empty and no date is given', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-19T12:00:00Z'));

    const emptySnapshot = {
      totalBalance: 0,
      income30d: 0,
      expense30d: 0,
      netFlow30d: 0,
      totalPayable: 0,
      totalOverdue: 0,
      unapprovedCash: 0,
      currency: 'USD',
      missingRates: [],
    };
    const shiftedSnapshot = { ...emptySnapshot, income30d: 200, expense30d: 50, netFlow30d: 150 };
    const latestTransactionDate = new Date('2026-01-10T08:30:00Z');

    vi
      .spyOn(service as any, 'getSnapshot')
      .mockResolvedValueOnce(emptySnapshot)
      .mockResolvedValueOnce(shiftedSnapshot);
    vi.spyOn(service as any, 'getLatestTransactionDate').mockResolvedValue(latestTransactionDate);
    vi.spyOn(service as any, 'getActions').mockResolvedValue([]);
    vi.spyOn(service as any, 'getCashFlow').mockResolvedValue([]);
    vi.spyOn(service as any, 'getTopMerchants').mockResolvedValue([]);
    vi.spyOn(service as any, 'getTopCategories').mockResolvedValue([]);
    vi.spyOn(service as any, 'getRecentTransactions').mockResolvedValue([]);
    vi.spyOn(service as any, 'getMemberRole').mockResolvedValue('member');
    vi.spyOn(service as any, 'getDataHealth').mockResolvedValue({} as any);

    const result = await service.getDashboard('user-1', 'ws-1', 'month');

    const adjustedWindow = createExpectedMonthWindow(latestTransactionDate);
    expect((service as any).getSnapshot).toHaveBeenNthCalledWith(
      2,
      'ws-1',
      adjustedWindow.since,
      adjustedWindow.endDate,
    );
    expect(result).toMatchObject({
      snapshot: shiftedSnapshot,
      effectiveEndDate: formatDateOnly(adjustedWindow.endDate),
      effectiveSince: formatDateOnly(adjustedWindow.since),
    });

    vi.useRealTimers();
  });

  it('getDashboard does not auto-shift for range=month when an explicit date is provided', async () => {
    const emptySnapshot = {
      totalBalance: 0,
      income30d: 0,
      expense30d: 0,
      netFlow30d: 0,
      totalPayable: 0,
      totalOverdue: 0,
      unapprovedCash: 0,
      currency: 'USD',
      missingRates: [],
    };

    vi.spyOn(service as any, 'getSnapshot').mockResolvedValue(emptySnapshot);
    vi
      .spyOn(service as any, 'getLatestTransactionDate')
      .mockResolvedValue(new Date('2026-01-10T08:30:00Z'));
    vi.spyOn(service as any, 'getActions').mockResolvedValue([]);
    vi.spyOn(service as any, 'getCashFlow').mockResolvedValue([]);
    vi.spyOn(service as any, 'getTopMerchants').mockResolvedValue([]);
    vi.spyOn(service as any, 'getTopCategories').mockResolvedValue([]);
    vi.spyOn(service as any, 'getRecentTransactions').mockResolvedValue([]);
    vi.spyOn(service as any, 'getMemberRole').mockResolvedValue('member');
    vi.spyOn(service as any, 'getDataHealth').mockResolvedValue({} as any);

    const result = await service.getDashboard('user-1', 'ws-1', 'month', '2026-03-01');

    expect((service as any).getSnapshot).toHaveBeenCalledTimes(1);
    expect((service as any).getLatestTransactionDate).not.toHaveBeenCalled();
    expect(result).not.toHaveProperty('effectiveEndDate');
    expect(result).not.toHaveProperty('effectiveSince');
  });

  it('getDashboard auto-shifts to the latest transaction window when current window is empty', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-19T12:00:00Z'));

    const emptySnapshot = {
      totalBalance: 1000,
      income30d: 0,
      expense30d: 0,
      netFlow30d: 0,
      totalPayable: 75,
      totalOverdue: 10,
      unapprovedCash: 0,
      currency: 'USD',
      missingRates: [],
    };
    const shiftedSnapshot = {
      ...emptySnapshot,
      income30d: 200,
      expense30d: 50,
      netFlow30d: 150,
    };
    // As the driver reads a `date` column: local midnight.
    const latestTransactionDate = new Date('2026-02-10T00:00:00');
    const cashFlow = [{ date: '2026-02-10', income: 200, expense: 50 }];
    const topMerchants = [{ name: 'Kaspi', amount: 50000, count: 10 }];
    const topCategories = [{ id: 'cat-1', name: 'Utilities', amount: 30000, count: 5 }];
    const recentTransactions: any[] = [];
    const dataHealth = {
      uncategorizedTransactions: 0,
      statementsWithErrors: 0,
      statementsPendingReview: 0,
      unapprovedCash: 0,
      lastUploadDate: null,
      hasData: false,
      parsingWarnings: 0,
    };

    vi
      .spyOn(service as any, 'getSnapshot')
      .mockResolvedValueOnce(emptySnapshot)
      .mockResolvedValueOnce(shiftedSnapshot);
    vi.spyOn(service as any, 'getLatestTransactionDate').mockResolvedValue(latestTransactionDate);
    vi.spyOn(service as any, 'getActions').mockResolvedValue([]);
    vi.spyOn(service as any, 'getCashFlow').mockResolvedValue(cashFlow);
    vi.spyOn(service as any, 'getTopMerchants').mockResolvedValue(topMerchants);
    vi.spyOn(service as any, 'getTopCategories').mockResolvedValue(topCategories);
    vi.spyOn(service as any, 'getRecentTransactions').mockResolvedValue(recentTransactions);
    vi.spyOn(service as any, 'getMemberRole').mockResolvedValue('admin');
    vi.spyOn(service as any, 'getDataHealth').mockResolvedValue(dataHealth);

    const result = await service.getDashboard('user-1', 'ws-1', '30d');

    const requestedWindow = createExpectedWindow(30, '2026-03-19T12:00:00Z');
    const adjustedWindow = createExpectedWindow(30, '2026-02-10T12:00:00Z');

    expect((service as any).getSnapshot).toHaveBeenNthCalledWith(
      1,
      'ws-1',
      requestedWindow.since,
      requestedWindow.endDate,
    );
    expect((service as any).getLatestTransactionDate).toHaveBeenCalledWith('ws-1');
    expect((service as any).getSnapshot).toHaveBeenNthCalledWith(
      2,
      'ws-1',
      adjustedWindow.since,
      adjustedWindow.endDate,
    );
    expect((service as any).getCashFlow).toHaveBeenCalledWith(
      'ws-1',
      adjustedWindow.since,
      adjustedWindow.endDate,
      30,
    );
    expect((service as any).getTopMerchants).toHaveBeenCalledWith(
      'ws-1',
      adjustedWindow.since,
      adjustedWindow.endDate,
      null,
    );
    expect((service as any).getTopCategories).toHaveBeenCalledWith(
      'ws-1',
      adjustedWindow.since,
      adjustedWindow.endDate,
    );
    expect(result).toMatchObject({
      snapshot: shiftedSnapshot,
      cashFlow,
      topMerchants,
      topCategories,
      effectiveEndDate: formatDateOnly(adjustedWindow.endDate),
      effectiveSince: formatDateOnly(adjustedWindow.since),
    });

    vi.useRealTimers();
  });

  it('getDashboard does not auto-shift when explicit end date is provided', async () => {
    const emptySnapshot = {
      totalBalance: 1000,
      income30d: 0,
      expense30d: 0,
      netFlow30d: 0,
      totalPayable: 75,
      totalOverdue: 10,
      unapprovedCash: 0,
      currency: 'USD',
      missingRates: [],
    };

    vi.spyOn(service as any, 'getSnapshot').mockResolvedValue(emptySnapshot);
    vi
      .spyOn(service as any, 'getLatestTransactionDate')
      .mockResolvedValue(new Date('2026-02-10T00:00:00'));
    vi.spyOn(service as any, 'getActions').mockResolvedValue([]);
    vi.spyOn(service as any, 'getCashFlow').mockResolvedValue([]);
    vi.spyOn(service as any, 'getTopMerchants').mockResolvedValue([]);
    vi.spyOn(service as any, 'getTopCategories').mockResolvedValue([]);
    vi.spyOn(service as any, 'getRecentTransactions').mockResolvedValue([]);
    vi.spyOn(service as any, 'getMemberRole').mockResolvedValue('admin');
    vi.spyOn(service as any, 'getDataHealth').mockResolvedValue({} as any);

    const result = await service.getDashboard('user-1', 'ws-1', '30d', '2026-03-01');

    expect((service as any).getSnapshot).toHaveBeenCalledTimes(1);
    expect((service as any).getLatestTransactionDate).not.toHaveBeenCalled();
    expect(result).not.toHaveProperty('effectiveEndDate');
    expect(result).not.toHaveProperty('effectiveSince');
  });

  it('getSnapshot calculates totals correctly from transactions, not wallets', async () => {
    // txResult (period income/expense) then balanceResult (all-time balance)
    const txQb = createQueryBuilderMock([
      { currency: 'USD', income: '1200', expense: '200', refunded: '30', unapprovedCash: '0' },
    ]);
    mockHeld([{ currency: 'USD', balance: '1500.5' }]);
    const payableQb = createQueryBuilderMock([
      { currency: 'USD', totalPayable: '300', totalOverdue: '50' },
    ]);

    transactionRepo.createQueryBuilder.mockReturnValueOnce(txQb);
    payableRepo.createQueryBuilder.mockReturnValue(payableQb);
    workspaceRepo.findOne.mockResolvedValue({ currency: 'USD' });

    const result = await (service as any).getSnapshot(
      'ws-1',
      new Date('2026-02-01'),
      new Date('2026-03-01'),
    );

    expect(result).toEqual({
      totalBalance: 1500.5,
      income30d: 1200,
      expense30d: 200,
      refunded30d: 30,
      netFlow30d: 1000,
      totalPayable: 300,
      totalOverdue: 50,
      unapprovedCash: 0,
      currency: 'USD',
      missingRates: [],
      notCountedRates: [],
      missing: [],
    });
    // walletRepo should NOT be used for balance computation
    expect(walletRepo.createQueryBuilder).not.toHaveBeenCalled();
  });

  it('getSnapshot counts only confirmed rows in income, expense and balance', async () => {
    const txQb = createQueryBuilderMock([
      { currency: 'USD', income: '0', expense: '0', unapprovedCash: '0' },
    ]);
    transactionRepo.createQueryBuilder.mockReturnValueOnce(txQb);
    payableRepo.createQueryBuilder.mockReturnValue(createQueryBuilderMock([]));
    workspaceRepo.findOne.mockResolvedValue({ currency: 'USD' });

    await (service as any).getSnapshot('ws-1', new Date('2026-02-01'), new Date('2026-03-01'));

    const [columns] = txQb.select.mock.calls[0] as [string[]];
    const column = (alias: string) => columns.find(sql => sql.endsWith(alias)) ?? '';
    expect(column('AS income')).toContain('t.is_verified = true');
    expect(column('AS expense')).toContain('t.is_verified = true');
    // Unapproved cash measures what still waits, so it keeps the unconfirmed rows.
    expect(column('AS "unapprovedCash"')).not.toContain('is_verified');
    // The balance counts rows as an account does: confirmed, not duplicate, not pending.
    const heldSql = (transactionRepo as any).query.mock.calls
      .map(([sql]: [string]) => sql)
      .find((sql: string) => /t\.wallet_id IS NULL/.test(sql));
    expect(heldSql).toContain('is_verified = true');
  });

  it('counts uncategorised rows for data health whether or not they are confirmed', async () => {
    const query = createQueryBuilderMock(0);
    transactionRepo.createQueryBuilder.mockReturnValueOnce(query);

    await (service as any).getUncategorizedCount('ws-1', null);

    expect(query.andWhere).not.toHaveBeenCalledWith('t.isVerified = true');
    expect(query.andWhere).toHaveBeenCalledWith(
      rowAwaitingCategorySql('t'),
      UNCATEGORIZED_SQL_PARAMS,
    );
    // A receipt is counted as its row or as a receipt to review, never on its own.
    expect(receiptRepo.createQueryBuilder).not.toHaveBeenCalled();
  });

  it('builds every trend and top list from confirmed rows only', () => {
    const query = createQueryBuilderMock([]);
    transactionRepo.createQueryBuilder.mockReturnValueOnce(query);

    (service as any).createTrendBaseQuery('ws-1', new Date('2026-02-01'), new Date('2026-03-01'));

    expect(query.andWhere).toHaveBeenCalledWith('t.isDuplicate = false');
    expect(query.andWhere).toHaveBeenCalledWith('t.isVerified = true');
  });

  it('getSnapshot converts grouped source currencies into the workspace currency', async () => {
    const txQb = createQueryBuilderMock([
      { currency: 'USD', income: '10', expense: '2', unapprovedCash: '1' },
      { currency: 'KZT', income: '1000', expense: '500', unapprovedCash: '0' },
    ]);
    mockHeld([
      { currency: 'USD', balance: '3' },
      { currency: 'KZT', balance: '700' },
    ]);
    const payableQb = createQueryBuilderMock([
      { currency: 'USD', totalPayable: '4', totalOverdue: '1' },
      { currency: 'KZT', totalPayable: '200', totalOverdue: '50' },
    ]);

    transactionRepo.createQueryBuilder.mockReturnValueOnce(txQb);
    payableRepo.createQueryBuilder.mockReturnValue(payableQb);
    workspaceRepo.findOne.mockResolvedValue({ currency: 'KZT' });
    exchangeRatesService.getRate.mockResolvedValue(500);
    exchangeRatesService.getRateOrNull.mockResolvedValue(500);

    const result = await (service as any).getSnapshot(
      'ws-1',
      new Date('2026-02-01'),
      new Date('2026-03-01'),
    );

    expect(result).toMatchObject({
      totalBalance: 2200,
      income30d: 6000,
      expense30d: 1500,
      netFlow30d: 4500,
      totalPayable: 2200,
      totalOverdue: 550,
      unapprovedCash: 500,
      currency: 'KZT',
      missingRates: [],
    });
    expect(exchangeRatesService.getRateOrNull).toHaveBeenCalledWith('USD', 'KZT', undefined, 'ws-1');
  });

  it("getSnapshot's list is its own, not its caller's (#787)", async () => {
    transactionRepo.createQueryBuilder
      .mockReturnValueOnce(createQueryBuilderMock([]))
      .mockReturnValueOnce(createQueryBuilderMock([]));
    payableRepo.createQueryBuilder.mockReturnValue(createQueryBuilderMock([]));
    workspaceRepo.findOne.mockResolvedValue({ currency: 'KZT' });

    const pending = (service as any).getSnapshot('ws-1', new Date('2026-02-01'), new Date('2026-03-01'));
    // The caller converts something of its own meanwhile.
    noteMissingRate('LEAK');

    expect((await pending).missingRates).toEqual([]);
  });

  it('getSnapshot names a bill currency without a rate, counted at face value (#787)', async () => {
    transactionRepo.createQueryBuilder
      .mockReturnValueOnce(createQueryBuilderMock([]))
      .mockReturnValueOnce(createQueryBuilderMock([]));
    payableRepo.createQueryBuilder.mockReturnValue(
      createQueryBuilderMock([{ currency: 'XTS', totalPayable: '40', totalOverdue: '0' }]),
    );
    workspaceRepo.findOne.mockResolvedValue({ currency: 'KZT' });
    exchangeRatesService.getRateOrNull.mockResolvedValue(null);

    const result = await (service as any).getSnapshot(
      'ws-1',
      new Date('2026-02-01'),
      new Date('2026-03-01'),
    );

    // No transaction in XTS, so only the bill can tell the banner.
    expect(result.totalPayable).toBeNull();
    expect(result.totalOverdue).toBeNull();
    expect(result.missingRates).toEqual(['XTS']);
    // The bill does not touch the flows: they are numbers.
    expect(result.income30d).toBe(0);
    expect(result.expense30d).toBe(0);
  });

  it('getSnapshot keeps the bills a number when they are all in the workspace currency', async () => {
    transactionRepo.createQueryBuilder
      .mockReturnValueOnce(createQueryBuilderMock([]))
      .mockReturnValueOnce(createQueryBuilderMock([]));
    payableRepo.createQueryBuilder.mockReturnValue(
      createQueryBuilderMock([{ currency: 'KZT', totalPayable: '40', totalOverdue: '0' }]),
    );
    workspaceRepo.findOne.mockResolvedValue({ currency: 'KZT' });
    exchangeRatesService.getRateOrNull.mockResolvedValue(null);

    const result = await (service as any).getSnapshot(
      'ws-1',
      new Date('2026-02-01'),
      new Date('2026-03-01'),
    );

    expect(result.totalPayable).toBe(40);
    expect(result.income30d).toBe(0);
  });

  it("getSnapshot converts each day's income and spending at that day's rate", async () => {
    const rateOn: Record<string, number> = { '2026-02-03': 400, '2026-02-20': 500 };
    transactionRepo.createQueryBuilder
      .mockReturnValueOnce(
        createQueryBuilderMock([
          { currency: 'USD', day: '2026-02-03', income: '10', expense: '1', unapprovedCash: '0' },
          { currency: 'USD', day: '2026-02-20', income: '10', expense: '2', unapprovedCash: '0' },
        ]),
      )
      .mockReturnValueOnce(createQueryBuilderMock([]));
    payableRepo.createQueryBuilder.mockReturnValue(createQueryBuilderMock([]));
    exchangeRatesService.getRateOrNull.mockImplementation(
      async (_from: string, _to: string, date: string) => rateOn[date] ?? null,
    );

    const result = await (service as any).getSnapshot(
      'ws-1',
      new Date('2026-02-01'),
      new Date('2026-03-01'),
    );

    expect(result.income30d).toBe(10 * rateOn['2026-02-03'] + 10 * rateOn['2026-02-20']);
    expect(result.expense30d).toBe(1 * rateOn['2026-02-03'] + 2 * rateOn['2026-02-20']);
  });

  it("getTopMerchants and getRecentTransactions convert each row at its own day's rate", async () => {
    const rateOn: Record<string, number> = { '2026-02-03': 400, '2026-02-20': 500 };
    exchangeRatesService.getRateOrNull.mockImplementation(
      async (_from: string, _to: string, date: string) => rateOn[date] ?? null,
    );
    const merchant = { name: 'ACME Store', currency: 'USD' };
    transactionRepo.createQueryBuilder.mockReturnValueOnce(
      createQueryBuilderMock([
        { ...merchant, day: '2026-02-03', amount: '10', count: '1', purchases: '1' },
        { ...merchant, day: '2026-02-20', amount: '20', count: '1', purchases: '1' },
      ]),
    );
    const [top] = await (service as any).getTopMerchants(
      'ws-1',
      new Date('2026-02-01'),
      new Date('2026-03-01'),
      null,
    );
    expect(top.amount).toBe(10 * rateOn['2026-02-03'] + 20 * rateOn['2026-02-20']);

    // From a statement, so the row links to its document and asks no bill for a link.
    const row = {
      transactionType: TransactionType.EXPENSE,
      currency: 'USD',
      statementId: 'statement-1',
      statementStatus: 'completed',
      parsingDetails: null,
      readable: true,
    };
    transactionRepo.createQueryBuilder.mockReturnValueOnce(
      createQueryBuilderMock([
        { ...row, id: 'tx-1', date: '2026-02-20', moved: '20' },
        { ...row, id: 'tx-2', date: '2026-02-03', moved: '10' },
      ]),
    );
    const recent = await (service as any).getRecentTransactions(
      'ws-1',
      new Date('2026-02-01'),
      new Date('2026-03-01'),
      null,
    );
    expect(recent.map((tx: { amount: number }) => tx.amount)).toEqual([
      -20 * rateOn['2026-02-20'],
      -10 * rateOn['2026-02-03'],
    ]);
  });

  it("getTopCategories adds one category's days each at its own rate, as Reports do", async () => {
    const rateOn: Record<string, number> = { '2026-02-03': 400, '2026-02-20': 500 };
    const row = { id: 'cat-1', name: 'Groceries', color: null, icon: null, currency: 'USD' };
    transactionRepo.createQueryBuilder.mockReturnValueOnce(
      createQueryBuilderMock([
        { ...row, day: '2026-02-03', amount: '10', count: '1', purchases: '1' },
        { ...row, day: '2026-02-20', amount: '10', count: '2', purchases: '2' },
      ]),
    );
    exchangeRatesService.getRateOrNull.mockImplementation(
      async (_from: string, _to: string, date: string) => rateOn[date] ?? null,
    );

    const [category] = await (service as any).getTopCategories(
      'ws-1',
      new Date('2026-02-01'),
      new Date('2026-03-01'),
    );

    expect(category).toMatchObject({
      id: row.id,
      amount: 10 * rateOn['2026-02-03'] + 2 * 10 * rateOn['2026-02-20'],
      count: 3,
    });
  });

  it('getSnapshot excludes error and processing statements from period totals', async () => {
    const txQb = createQueryBuilderMock([
      { currency: 'USD', income: '1200', expense: '200', unapprovedCash: '0' },
    ]);
    mockHeld([{ currency: 'USD', balance: '1500.5' }]);
    const payableQb = createQueryBuilderMock([
      { currency: 'USD', totalPayable: '300', totalOverdue: '50' },
    ]);

    transactionRepo.createQueryBuilder.mockReturnValueOnce(txQb);
    payableRepo.createQueryBuilder.mockReturnValue(payableQb);
    workspaceRepo.findOne.mockResolvedValue({ currency: 'USD' });

    await (service as any).getSnapshot('ws-1', new Date('2026-02-01'), new Date('2026-03-01'));

    // A row without a statement counts; one on a failed or unread statement does not.
    expect(txQb.andWhere).toHaveBeenCalledWith(
      '(s.id IS NULL OR (s.deletedAt IS NULL AND s.status NOT IN (:...excludedStatuses)))',
      { excludedStatuses: [StatementStatus.ERROR, StatementStatus.PROCESSING] },
    );
  });

  it('getSnapshot excludes duplicate transactions from period totals and total balance', async () => {
    const txQb = createQueryBuilderMock([
      { currency: 'USD', income: '1200', expense: '200', unapprovedCash: '0' },
    ]);
    mockHeld([{ currency: 'USD', balance: '1500.5' }]);
    const payableQb = createQueryBuilderMock([
      { currency: 'USD', totalPayable: '300', totalOverdue: '50' },
    ]);

    transactionRepo.createQueryBuilder.mockReturnValueOnce(txQb);
    payableRepo.createQueryBuilder.mockReturnValue(payableQb);
    workspaceRepo.findOne.mockResolvedValue({ currency: 'USD' });

    await (service as any).getSnapshot('ws-1', new Date('2026-02-01'), new Date('2026-03-01'));

    expect(txQb.andWhere).toHaveBeenCalledWith('t.isDuplicate = false');
    // The balance counts rows as an account does: confirmed, not duplicate, not pending.
    const heldSql = (transactionRepo as any).query.mock.calls
      .map(([sql]: [string]) => sql)
      .find((sql: string) => /t\.wallet_id IS NULL/.test(sql));
    expect(heldSql).toContain('is_duplicate = false');
  });

  it('applyActiveStatementTransactionFilters applies the shared workspace and date filters', () => {
    const qb = createQueryBuilderMock([]);
    const since = new Date('2026-02-01T00:00:00Z');
    const endDate = new Date('2026-03-01T23:59:59Z');

    (service as any).applyActiveStatementTransactionFilters(qb, 'ws-1', since, endDate);

    expect(qb.where).toHaveBeenCalledWith('t.workspaceId = :workspaceId', { workspaceId: 'ws-1' });
    expect(qb.andWhere).toHaveBeenCalledWith('t.transactionDate BETWEEN :since AND :endDate', {
      since,
      endDate,
    });
    expect(qb.andWhere).toHaveBeenCalledWith(expect.stringContaining('deleted_at IS NOT NULL'));
    expect(qb.andWhere).toHaveBeenCalledWith('t.isDuplicate = false');
    expect(qb.andWhere).toHaveBeenCalledWith(expect.stringContaining('unread.status IN'));
  });

  it('getActions returns only non-zero action items', async () => {
    statementRepo.count.mockResolvedValueOnce(0).mockResolvedValueOnce(2);
    payableRepo.createQueryBuilder.mockReturnValue(createQueryBuilderMock(0));
    const uncategorizedQb = createQueryBuilderMock(2);
    const uncategorizedReceiptQb = createQueryBuilderMock(1);
    transactionRepo.createQueryBuilder.mockReturnValue(uncategorizedQb);
    receiptRepo.createQueryBuilder.mockReturnValue(uncategorizedReceiptQb);
    receiptRepo.count.mockResolvedValueOnce(1);

    const result = await (service as any).getActions('user-1', 'ws-1');

    const types = result.map((item: any) => item.type);
    expect(types).toEqual([
      'statements_pending_review',
      'transactions_uncategorized',
      'receipts_pending_review',
    ]);
    expect(result).toHaveLength(3);
    // The page itself, not the stub at /statements/approve that redirects to it.
    expect(result[0]).toMatchObject({ href: '/review' });
    expect(result.find((item: any) => item.type === 'transactions_uncategorized')).toMatchObject({
      href: '/statements/submit?categoryId=uncategorized',
    });
    expect(result.find((item: any) => item.type === 'receipts_pending_review')).toMatchObject({
      href: '/statements/submit?status=needs_review',
    });
  });

  it('getActions links overdue payments to the overdue payables filter', async () => {
    statementRepo.count.mockResolvedValueOnce(0).mockResolvedValueOnce(0);
    // Counted with the list's own query: by due date, part-paid late bills included (#1753).
    const overdueQb = createQueryBuilderMock(2);
    payableRepo.createQueryBuilder.mockReturnValue(overdueQb);
    payableRepo.count.mockClear();
    const uncategorizedQb = createQueryBuilderMock(0);
    const uncategorizedReceiptQb = createQueryBuilderMock(0);
    transactionRepo.createQueryBuilder.mockReturnValue(uncategorizedQb);
    receiptRepo.createQueryBuilder.mockReturnValue(uncategorizedReceiptQb);
    receiptRepo.count.mockResolvedValueOnce(0);

    const result = await (service as any).getActions('user-1', 'ws-1');

    expect(result).toEqual([
      expect.objectContaining({
        type: 'payments_overdue',
        count: 2,
        href: '/statements/pay?status=overdue',
      }),
    ]);
    expect(overdueQb.andWhere).toHaveBeenCalledWith('payable.direction = :direction', {
      direction: 'payable',
    });
    // The Overdue filter itself, open and past its due date, not another status that leaves those out.
    const overdueFilter = overdueQb.andWhere.mock.calls.filter(([sql]) =>
      String(sql).includes(':today'),
    );
    expect(overdueFilter).toEqual([
      [
        expect.stringMatching(
          /^\(payable\.status NOT IN \('paid', 'archived'\)\s+AND payable\.due_date IS NOT NULL AND payable\.due_date < :today\)$/,
        ),
        { today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) },
      ],
    ]);
    // Not the stored status the morning sweep writes.
    expect(payableRepo.count).not.toHaveBeenCalled();
  });

  it('getCashFlow groups by date for 30d range', async () => {
    const rows = [
      { date: '2026-02-01', currency: 'KZT', income: '100', expense: '50' },
      { date: '2026-02-02', currency: 'KZT', income: '0', expense: '25' },
    ];
    const cashFlowQb = createQueryBuilderMock(rows);
    transactionRepo.createQueryBuilder.mockReturnValue(cashFlowQb);

    const result = await (service as any).getCashFlow(
      'ws-1',
      new Date(2026, 1, 1),
      new Date(2026, 1, 3),
      30,
    );

    expect(result).toEqual([
      { date: '2026-02-01', income: 100, expense: 50, budgeted: 0 },
      { date: '2026-02-02', income: 0, expense: 25, budgeted: 0 },
      { date: '2026-02-03', income: 0, expense: 0, budgeted: 0 },
    ]);
    expect(cashFlowQb.andWhere).toHaveBeenCalledWith(expect.stringContaining('unread.status IN'));
    expect(cashFlowQb.andWhere).toHaveBeenCalledWith('t.isDuplicate = false');
  });

  it('getCashFlow groups by week for 90d range', async () => {
    const rows = [
      { date: '2026-05', currency: 'KZT', income: '500', expense: '200' },
      { date: '2026-06', currency: 'KZT', income: '300', expense: '100' },
    ];
    const cashFlowQb = createQueryBuilderMock(rows);
    transactionRepo.createQueryBuilder.mockReturnValue(cashFlowQb);

    const result = await (service as any).getCashFlow(
      'ws-1',
      new Date(2026, 0, 27),
      new Date(2026, 1, 9),
      90,
    );

    // Verify the query builder was called (weekly grouping used IYYY-IW format)
    expect(cashFlowQb.select).toHaveBeenCalledWith("TO_CHAR(t.transactionDate, 'IYYY-IW')", 'date');
    expect(result).toEqual([
      { date: '2026-05', income: 500, expense: 200, budgeted: 0 },
      { date: '2026-06', income: 300, expense: 100, budgeted: 0 },
      { date: '2026-07', income: 0, expense: 0, budgeted: 0 },
    ]);
  });

  it("getCashFlow adds each day's budgeted share, converted and never above its spending", async () => {
    const month = createExpectedMonthWindow('2026-10-15');
    vi.spyOn(service as any, 'sumCashFlowByBucket').mockResolvedValue(
      new Map([
        ['2026-10-03', { date: '2026-10-03', income: 0, expense: 60, budgeted: 0 }],
        ['2026-10-09', { date: '2026-10-09', income: 500, expense: 70, budgeted: 0 }],
      ]),
    );
    const rate = 2;
    exchangeRatesService.getRateOrNull.mockResolvedValue(rate);
    budgetsService.withinLimitSpending.mockResolvedValue([
      { date: '2026-10-03', currency: 'EUR', amount: 10 },
      { date: '2026-10-03', currency: 'EUR', amount: 15 },
      // More than the day spent, as the budgets count rows a little differently.
      { date: '2026-10-09', currency: 'EUR', amount: 50 },
    ]);

    const points: Array<{ date: string; expense: number; budgeted: number }> = await (
      service as any
    ).getCashFlow('ws-1', month.since, month.endDate, 31);

    expect(budgetsService.withinLimitSpending).toHaveBeenCalledWith(
      'ws-1',
      month.since,
      month.endDate,
    );
    const byDay = Object.fromEntries(points.map(point => [point.date, point.budgeted]));
    expect(byDay['2026-10-03']).toBe((10 + 15) * rate);
    expect(byDay['2026-10-09']).toBe(70);
    expect(byDay['2026-10-04']).toBe(0);
    expect(points).toHaveLength(31);
  });

  it("names each spend's budgeted part for the cash-flow tooltip", async () => {
    const row = (id: string, transactionType: TransactionType, amount: string) => ({
      id,
      date: '2026-10-16',
      counterpartyName: `ACME ${id}`,
      fileName: null,
      transactionType,
      moved: amount,
      currency: 'KZT',
      isPrivate: false,
      ownerMemberId: null,
      readable: true,
      statementId: `st-${id}`,
      statementStatus: StatementStatus.COMPLETED,
      parsingDetails: {},
    });
    transactionRepo.createQueryBuilder.mockReturnValue(
      createQueryBuilderMock([
        row('pay', TransactionType.EXPENSE, '11'),
        row('market', TransactionType.EXPENSE, '70'),
        row('sale', TransactionType.INCOME, '1125'),
      ]),
    );
    budgetsService.withinLimitSpending.mockResolvedValue([
      { transactionId: 'pay', date: '2026-10-16', currency: 'KZT', amount: 11 },
      { transactionId: 'market', date: '2026-10-16', currency: 'KZT', amount: 40 },
    ]);

    const entriesService = new CashFlowEntriesService(
      transactionRepo as any,
      receiptRepo,
      payableRepo,
      service,
      budgetsService as any,
    );
    const { entries } = await entriesService.getCashFlowEntries('ws-1', '2026-10', null);

    const budgeted = Object.fromEntries(entries.map(entry => [entry.name, entry.budgeted]));
    expect(budgeted).toEqual({ 'ACME pay': 11, 'ACME market': 40, 'ACME sale': 0 });
  });

  it('links each cash-flow row to its document, and not when it is private to someone else', async () => {
    const row = (id: string, isPrivate: boolean) => ({
      id,
      date: '2026-10-16',
      counterpartyName: `ACME ${id}`,
      fileName: null,
      transactionType: TransactionType.EXPENSE,
      moved: '10',
      currency: 'KZT',
      isPrivate,
      ownerMemberId: isPrivate ? 'member-2' : null,
      // What the query's privacy column answers for member-1.
      readable: !isPrivate,
      statementId: `st-${id}`,
      statementStatus: StatementStatus.COMPLETED,
      parsingDetails: {},
    });
    budgetsService.withinLimitSpending.mockResolvedValue([]);

    const entriesService = new CashFlowEntriesService(
      transactionRepo as any,
      receiptRepo,
      payableRepo,
      service,
      budgetsService as any,
    );
    const qb = createQueryBuilderMock([row('shared', false), row('hidden', true)]);
    transactionRepo.createQueryBuilder.mockReturnValue(qb);
    const { entries } = await entriesService.getCashFlowEntries('ws-1', '2026-10', 'member-1');

    expect(entries.map(entry => entry.href)).toEqual(['/statements/st-shared/edit', null]);
    expect(qb.addSelect).toHaveBeenCalledWith(readablePrivateSql('t'), 'readable');
    expect(qb.setParameter).toHaveBeenCalledWith(PRIVACY_VIEWER_PARAM, 'member-1');
  });

  it('getCashFlow leaves weekly buckets without a budgeted share', async () => {
    const window = createExpectedWindow(90, '2026-10-15');
    vi
      .spyOn(service as any, 'sumCashFlowByBucket')
      .mockResolvedValue(
        new Map([['2026-W40', { date: '2026-W40', income: 0, expense: 60, budgeted: 0 }]]),
      );

    await (service as any).getCashFlow('ws-1', window.since, window.endDate, 90);

    expect(budgetsService.withinLimitSpending).not.toHaveBeenCalled();
  });

  it('getTransactionGroupFormat switches to weekly buckets for 90-day ranges', () => {
    expect((service as any).getTransactionGroupFormat(30)).toBe("'YYYY-MM-DD'");
    expect((service as any).getTransactionGroupFormat(90)).toBe("'IYYY-IW'");
  });

  it('getTopMerchants returns top 5 expense merchants sorted by amount', async () => {
    const rows = [
      { name: 'Kaspi', currency: 'KZT', amount: '5000', count: '10', purchases: '10' },
      { name: 'Halyk', currency: 'KZT', amount: '6000', count: '5', purchases: '5' },
    ];
    const qb = createQueryBuilderMock(rows);
    transactionRepo.createQueryBuilder.mockReturnValue(qb);

    const result = await (service as any).getTopMerchants(
      'ws-1',
      new Date('2026-02-01'),
      new Date('2026-03-01'),
    );

    expect(result).toEqual([
      { name: 'Kaspi', amount: 50000, count: 10 },
      { name: 'Halyk', amount: 30000, count: 5 },
    ]);
    expect(qb.limit).not.toHaveBeenCalled();
    expect(qb.andWhere).toHaveBeenCalledWith(expect.stringContaining('unread.status IN'));
    expect(qb.andWhere).toHaveBeenCalledWith('t.isDuplicate = false');
  });

  it('getTopCategories returns categories sorted by amount, with color, icon and percent', async () => {
    const rows = [
      {
        id: 'cat-1',
        name: 'Utilities',
        color: '#0584C7',
        icon: '/uploads/utilities.png',
        currency: 'KZT',
        amount: '5000',
        count: '8',
        purchases: '8',
      },
      { id: null, name: null, color: null, icon: null, currency: 'KZT', amount: '5000', count: '3', purchases: '3' },
    ];
    const qb = createQueryBuilderMock(rows);
    transactionRepo.createQueryBuilder.mockReturnValue(qb);

    const result = await (service as any).getTopCategories(
      'ws-1',
      new Date('2026-02-01'),
      new Date('2026-03-01'),
    );

    expect(result).toEqual([
      {
        id: 'cat-1',
        name: 'Utilities',
        color: '#0584C7',
        icon: '/uploads/utilities.png',
        amount: 40000,
        count: 8,
        percent: 72.73,
      },
      {
        id: null,
        name: null,
        color: '#898781',
        icon: null,
        amount: 15000,
        count: 3,
        percent: 27.27,
      },
    ]);
    expect(qb.limit).not.toHaveBeenCalled();
    expect(qb.andWhere).toHaveBeenCalledWith(expect.stringContaining('unread.status IN'));
    expect(qb.andWhere).toHaveBeenCalledWith('t.isDuplicate = false');
  });

  it('getTopCategories folds a category with no spend out of the results entirely', async () => {
    const qb = createQueryBuilderMock([]);
    transactionRepo.createQueryBuilder.mockReturnValue(qb);

    const result = await (service as any).getTopCategories(
      'ws-1',
      new Date('2026-02-01'),
      new Date('2026-03-01'),
    );

    expect(result).toEqual([]);
  });

  it('getTopCategories collapses categories past the top 8 into a single Other bucket, with percentages summing to exactly 100', async () => {
    // 9 categories, amounts 900..100 (descending), each on its own currency row
    // to also exercise the per-currency aggregation path.
    const rows = Array.from({ length: 9 }, (_, i) => ({
      id: `cat-${i + 1}`,
      name: `Category ${i + 1}`,
      color: `#00000${i}`,
      icon: null,
      currency: 'KZT',
      amount: String(900 - i * 100),
      count: '1',
        purchases: '1',
    }));
    const qb = createQueryBuilderMock(rows);
    transactionRepo.createQueryBuilder.mockReturnValue(qb);

    const result = await (service as any).getTopCategories(
      'ws-1',
      new Date('2026-02-01'),
      new Date('2026-03-01'),
    );

    expect(result).toHaveLength(9);
    const other = result[8];
    expect(other).toMatchObject({
      id: null,
      name: null,
      isOther: true,
      color: '#898781',
      icon: null,
      amount: 100,
      count: 1,
    });
    // The 9th category (amount 100) is the only one folded in.
    const totalPercent = result.reduce((sum: number, row: any) => sum + row.percent, 0);
    expect(totalPercent).toBeCloseTo(100, 2);
    expect(result.slice(0, 8).every((row: any) => row.isOther === undefined)).toBe(true);
  });

  it('getLatestTransactionDate returns the latest valid transaction date', async () => {
    // As the driver reads a `date` column: local midnight.
    const latestTransactionDate = new Date('2026-02-10T00:00:00');
    const qb = createQueryBuilderMock({ latestTransactionDate });
    transactionRepo.createQueryBuilder.mockReturnValue(qb);

    const result = await (service as any).getLatestTransactionDate('ws-1');

    expect(result).toEqual(latestTransactionDate);
    expect(qb.andWhere).toHaveBeenCalledWith(expect.stringContaining('deleted_at IS NOT NULL'));
    expect(qb.andWhere).toHaveBeenCalledWith(expect.stringContaining('unread.status IN'));
  });

  it('getRecentTransactions returns signed amounts and a masked bank/account label', async () => {
    const rows = [
      {
        id: 'tx-income',
        description: 'Salary',
        moved: '150000',
        transactionType: TransactionType.INCOME,
        currency: 'KZT',
        date: '2026-02-10',
        categoryId: 'cat-1',
        categoryName: 'Salary',
        categoryColor: '#10b981',
        categoryIcon: null,
        bankName: BankName.KASPI,
        accountNumber: 'KZ1234567890124821',
        statementId: 'st-bank',
        statementStatus: StatementStatus.COMPLETED,
        parsingDetails: null,
        readable: true,
      },
      {
        id: 'tx-expense',
        description: 'Grocery Store',
        moved: '5000',
        transactionType: TransactionType.EXPENSE,
        currency: 'KZT',
        date: '2026-02-09',
        categoryId: null,
        categoryName: null,
        categoryColor: null,
        categoryIcon: null,
        bankName: BankName.OTHER,
        accountNumber: null,
        statementId: 'st-scan',
        statementStatus: StatementStatus.COMPLETED,
        parsingDetails: { detectedBy: 'receipt-scan' },
        readable: true,
      },
    ];
    const qb = createQueryBuilderMock(rows);
    transactionRepo.createQueryBuilder.mockReturnValue(qb);
    receiptRepo.find.mockResolvedValueOnce([
      { id: 'rc-1', statementId: 'st-scan', source: ReceiptSource.SCAN },
    ]);

    const result = await (service as any).getRecentTransactions(
      'ws-1',
      new Date('2026-02-01'),
      new Date('2026-02-28'),
    );

    expect(qb.limit).toHaveBeenCalledWith(12);
    expect(result).toEqual([
      {
        id: 'tx-income',
        description: 'Salary',
        amount: 150000,
        currency: 'KZT',
        date: '2026-02-10',
        account: 'Kaspi •••• 4821',
        origin: 'file',
        categoryId: 'cat-1',
        categoryName: 'Salary',
        categoryColor: '#10b981',
        categoryIcon: null,
        // A row opens its document, as in the Documents list.
        href: '/statements/st-bank/edit',
      },
      {
        id: 'tx-expense',
        description: 'Grocery Store',
        amount: -5000,
        currency: 'KZT',
        date: '2026-02-09',
        // No account and no bank anyone knows: the card names the scan, not "Bank".
        account: null,
        origin: 'receipt',
        categoryId: null,
        categoryName: null,
        categoryColor: '#898781',
        categoryIcon: null,
        // A scan opens its receipt.
        href: '/storage/receipts/rc-1',
      },
    ]);
  });

  it('getRecentTransactions gives a transaction entered by hand no link', async () => {
    const qb = createQueryBuilderMock([
      {
        id: 'tx-manual',
        description: 'Sold Mac Mini M4',
        moved: '1132',
        transactionType: TransactionType.INCOME,
        currency: 'USD',
        date: '2026-10-16',
        categoryId: null,
        categoryName: null,
        categoryColor: null,
        categoryIcon: null,
        bankName: null,
        accountNumber: null,
        statementId: null,
        statementStatus: null,
        parsingDetails: null,
        readable: true,
      },
    ]);
    transactionRepo.createQueryBuilder.mockReturnValue(qb);
    payableRepo.manager = { getRepository: () => ({ find: vi.fn(async () => []) }) };
    payableRepo.find.mockResolvedValue([]);
    // No receipt booked it.
    receiptRepo.find.mockResolvedValue([]);

    const [row] = await (service as any).getRecentTransactions(
      'ws-1',
      new Date('2026-10-01'),
      new Date('2026-10-31'),
    );

    // No document and no bill behind it: no link, not one to /storage/null.
    expect(row.href).toBeNull();

    // Marked received from a sale: it opens the sale in Income, ringed.
    payableRepo.find.mockResolvedValue([
      { id: 'sale-1', direction: 'receivable', linkedTransactionId: 'tx-manual' },
    ]);
    const [sale] = await (service as any).getRecentTransactions(
      'ws-1',
      new Date('2026-10-01'),
      new Date('2026-10-31'),
    );
    expect(sale.href).toBe(`/statements/receive?focus=${encodeURIComponent('payable:sale-1')}`);
  });

  it('getRecentTransactions links no row private to someone else to its document (#1958)', async () => {
    const row = (id: string, ownerMemberId: string | null) => ({
      id,
      description: ownerMemberId === 'member-2' ? '—' : `ACME ${id}`,
      moved: '10',
      transactionType: TransactionType.EXPENSE,
      currency: 'USD',
      date: '2026-10-16',
      categoryId: null,
      categoryName: null,
      categoryColor: null,
      categoryIcon: null,
      bankName: null,
      accountNumber: null,
      statementId: `st-${id}`,
      statementStatus: StatementStatus.COMPLETED,
      parsingDetails: {},
      // What the query's privacy column answers for member-1.
      readable: ownerMemberId !== 'member-2',
    });
    const qb = createQueryBuilderMock([
      row('shared', null),
      row('mine', 'member-1'),
      row('hidden', 'member-2'),
    ]);
    transactionRepo.createQueryBuilder.mockReturnValue(qb);

    const result = await (service as any).getRecentTransactions(
      'ws-1',
      new Date('2026-10-01'),
      new Date('2026-10-31'),
      'member-1',
    );

    expect(qb.addSelect).toHaveBeenCalledWith(readablePrivateSql('t'), 'readable');
    expect(qb.setParameter).toHaveBeenCalledWith(PRIVACY_VIEWER_PARAM, 'member-1');
    // As in the cash-flow tooltip: someone else's private row keeps its document to itself.
    expect(result.map((entry: { href: string | null }) => entry.href)).toEqual([
      '/statements/st-shared/edit',
      '/statements/st-mine/edit',
      null,
    ]);
  });

  it('getMemberRole returns correct role', async () => {
    memberRepo.findOne.mockResolvedValue({ role: WorkspaceRole.ADMIN });
    const adminRole = await (service as any).getMemberRole('user-1', 'ws-1');
    expect(adminRole).toBe('admin');

    memberRepo.findOne.mockResolvedValue(null);
    const defaultRole = await (service as any).getMemberRole('user-1', 'ws-1');
    expect(defaultRole).toBe('member');
  });

  it('getTrends auto-shifts to the latest transaction window when current window has no rows', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-19T12:00:00Z'));

    vi
      .spyOn(service as any, 'getLatestTransactionDate')
      .mockResolvedValue(new Date('2026-02-10T00:00:00'));

    transactionRepo.createQueryBuilder
      .mockReturnValueOnce(createQueryBuilderMock([]))
      .mockReturnValueOnce(createQueryBuilderMock([]))
      .mockReturnValueOnce(createQueryBuilderMock([]))
      .mockReturnValueOnce(createQueryBuilderMock({ income: '0', expense: '0', rows: '0' }))
      .mockReturnValueOnce(
        createQueryBuilderMock([{ date: '2026-02-10', income: '100', expense: '40' }]),
      )
      .mockReturnValueOnce(
        createQueryBuilderMock([
          { name: 'Utilities', color: '#eab308', icon: 'mdi:flash', amount: '40', count: '1' },
        ]),
      )
      .mockReturnValueOnce(
        createQueryBuilderMock([{ name: 'Client A', amount: '100', count: '1' }]),
      )
      .mockReturnValueOnce(createQueryBuilderMock({ income: '100', expense: '40', rows: '2' }))
      .mockReturnValueOnce(createQueryBuilderMock([]));

    const result = await service.getTrends('ws-1', 30);
    const adjustedWindow = createExpectedWindow(30, '2026-02-10T08:30:00Z');

    expect((service as any).getLatestTransactionDate).toHaveBeenCalledWith('ws-1');
    expect(result).toEqual({
      dailyTrend: expect.arrayContaining([{ date: '2026-02-10', income: 100, expense: 40 }]),
      forecast: [],
      notCountedRates: [],
      categories: [
        { name: 'Utilities', color: '#eab308', icon: 'mdi:flash', amount: 40, count: 1 },
      ],
      counterparties: [{ name: 'Client A', amount: 100, count: 1 }],
      sources: {
        statements: {
          income: 100,
          expense: 40,
          rows: 2,
        },
      },
      effectiveEndDate: formatDateOnly(adjustedWindow.endDate),
      effectiveSince: formatDateOnly(adjustedWindow.since),
    });
    expect(result.dailyTrend).toHaveLength(31);
    expect(result.dailyTrend[0]).toEqual({ date: '2026-01-11', income: 0, expense: 0 });

    vi.useRealTimers();
  });

  it('getTrendData excludes duplicate transactions from all aggregate queries', async () => {
    const dailyQb = createQueryBuilderMock([]);
    const categoryQb = createQueryBuilderMock([]);
    const counterpartyQb = createQueryBuilderMock([]);
    const sourceQb = createQueryBuilderMock({ income: '0', expense: '0', rows: '0' });

    transactionRepo.createQueryBuilder
      .mockReturnValueOnce(dailyQb)
      .mockReturnValueOnce(categoryQb)
      .mockReturnValueOnce(counterpartyQb)
      .mockReturnValueOnce(sourceQb);

    await (service as any).getTrendData('ws-1', new Date('2026-02-01'), new Date('2026-03-01'), 30);

    expect(dailyQb.andWhere).toHaveBeenCalledWith('t.isDuplicate = false');
    expect(categoryQb.andWhere).toHaveBeenCalledWith('t.isDuplicate = false');
    expect(counterpartyQb.andWhere).toHaveBeenCalledWith('t.isDuplicate = false');
    expect(sourceQb.andWhere).toHaveBeenCalledWith('t.isDuplicate = false');
  });

  it('getDataHealth counts what Review still asks about, by the queue’s own rules', async () => {
    const warningsQb = createQueryBuilderMock(4);
    const pendingReceiptQb = createQueryBuilderMock(1);
    const unconfirmedQb = createQueryBuilderMock(3);
    const duplicatesQb = createQueryBuilderMock(1);
    const cashQb = createQueryBuilderMock([{ currency: 'KZT', amount: '-19.63' }]);

    transactionRepo.createQueryBuilder
      .mockReturnValueOnce(createQueryBuilderMock(6))
      .mockReturnValueOnce(unconfirmedQb)
      .mockReturnValueOnce(duplicatesQb)
      .mockReturnValueOnce(cashQb);
    receiptRepo.createQueryBuilder.mockReturnValueOnce(pendingReceiptQb);
    statementRepo.count.mockResolvedValueOnce(1).mockResolvedValueOnce(2);
    statementRepo.findOne.mockResolvedValue({ createdAt: new Date('2026-03-17T00:00:00Z') });
    statementRepo.createQueryBuilder.mockReturnValue(warningsQb);

    const result = await (service as any).getDataHealth('ws-1');

    expect(result).toMatchObject({
      uncategorizedTransactions: 6,
      statementsWithErrors: 1,
      // Unconfirmed rows plus possible duplicates: what Review lists.
      statementsPendingReview: 4,
      statementsPendingSubmit: 2,
      receiptsPendingReview: 1,
      parsingWarnings: 4,
      // Money in rows nobody confirmed yet, not in statements of a given status.
      unapprovedCash: -19.63,
    });
    expect(unconfirmedQb.andWhere).toHaveBeenCalledWith('t.isVerified = false');
    expect(unconfirmedQb.andWhere).toHaveBeenCalledWith('t.isDuplicate = false');
    expect(duplicatesQb.andWhere).toHaveBeenCalledWith('t.isDuplicate = true');
    expect(cashQb.andWhere).toHaveBeenCalledWith('t.isVerified = false');
    expect(pendingReceiptQb.andWhere).toHaveBeenCalledWith('receipt.transactionId IS NULL');
    expect(statementRepo.count).toHaveBeenNthCalledWith(2, {
      where: {
        workspaceId: 'ws-1',
        status: StatementStatus.UPLOADED,
        deletedAt: IsNull(),
      },
    });
    expect(warningsQb.andWhere).toHaveBeenCalledWith(
      "jsonb_array_length(COALESCE(s.parsing_details->'warnings', '[]'::jsonb)) > 0",
    );
  });
  describe('getCommitments', () => {
    const commitmentDay = (offset: number) => {
      const now = new Date();
      return new Date(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offset);
    };

    // No account yet: the money there is is what the rows booked to no account add up to.
    const primeBalance = (balance: string) => mockHeld([{ currency: 'KZT', balance }]);

    it('starts from the everyday accounts and the banks no account holds, once there are accounts', async () => {
      const query = (transactionRepo as any).query as Mock;
      query.mockImplementation(async (sql: string) =>
        sql.includes('COUNT(*)')
          ? [{ count: 2 }]
          : sql.includes('FROM wallets')
            ? [
                { id: 'wallet-1', name: 'Checking', currency: 'KZT', initial_balance: '700' },
                { id: 'wallet-2', name: 'Card', currency: 'KZT', initial_balance: '-250' },
              ]
            : /t\.wallet_id IS NULL/.test(sql)
              ? []
              : [{ currency: 'KZT', balance: '150' }],
      );
      // The card's rows, read as the Accounts page reads them.
      transactionRepo.createQueryBuilder.mockReturnValue(
        createQueryBuilderMock([
          { walletId: 'wallet-2', currency: 'KZT', date: '2026-01-05', net: '50', count: '1' },
        ]),
      );
      payableRepo.find.mockResolvedValue([]);
      subscriptionRepo.find.mockResolvedValue([]);

      const result = await service.getCommitments('ws-1', 10);

      expect(result.openingBalance).toBe(650);
      const wallets = query.mock.calls.find(([sql]) => String(sql).includes('initial_balance'));
      expect(wallets?.[1]).toEqual(['ws-1', ['checking', 'cash', 'credit_card']]);
    });

    it('has no opening balance, and no totals, while money is in a currency with no rate', async () => {
      mockHeld([
        { currency: 'KZT', balance: '100' },
        { currency: 'XTS', balance: '50' },
      ]);
      exchangeRatesService.getRateOrNull.mockImplementation(async (from: string) =>
        from === 'XTS' ? null : 1,
      );
      payableRepo.find.mockResolvedValue([]);
      subscriptionRepo.find.mockResolvedValue([]);

      const result = await service.getCommitments('ws-1', 10);

      expect(result.openingBalance).toBeNull();
      expect(result.totalCommitted).toBeNull();
      expect(result.lowestBalance).toBeNull();
      expect(result.days).toEqual([]);
      expect(result.missingRates).toEqual(['XTS']);
    });

    it('pulls overdue payables to today and keeps undated ones off the curve', async () => {
      primeBalance('1000');
      payableRepo.find.mockResolvedValue([
        { id: 'p-overdue', vendor: 'Late Co', amount: '300', currency: 'KZT', dueDate: formatDateOnly(commitmentDay(-5)) },
        { id: 'p-soon', vendor: 'Soon Co', amount: '500', currency: 'KZT', dueDate: formatDateOnly(commitmentDay(3)) },
        { id: 'p-undated', vendor: 'No Date Co', amount: '700', currency: 'KZT', dueDate: null },
      ]);
      subscriptionRepo.find.mockResolvedValue([]);

      const result = await service.getCommitments('ws-1', 10);

      expect(result.openingBalance).toBe(1000);
      expect(result.horizonDays).toBe(10);
      expect(result.days).toHaveLength(10);
      // The overdue payable is still owed, so it lands on day zero rather than in the past.
      expect(result.items[0]).toMatchObject({
        sourceId: 'p-overdue',
        date: formatDateOnly(commitmentDay(0)),
        isOverdue: true,
      });
      expect(result.unscheduledCommitted).toBe(700);
      expect(result.totalCommitted).toBe(800);
      expect(result.days[0].balance).toBe(700);
      expect(result.days[3].balance).toBe(200);
      expect(result.lowestBalance).toBe(200);
      expect(result.shortfallDate).toBeNull();
    });

    it('projects the occurrences of a repeating bill not made yet, at the series amount', async () => {
      vi.useFakeTimers().setSystemTime(new Date(Date.UTC(2026, 0, 15)));
      try {
        primeBalance('5000');
        // The January bill exists (changed to 900 for that month alone); February does not yet.
        const january = {
          id: 'p-rent',
          workspaceId: 'ws-1',
          vendor: 'ACME Rent',
          amount: '900.00',
          baseAmount: '1000.00',
          currency: 'KZT',
          dueDate: '2026-01-31',
          occurrenceDate: '2026-01-31',
          recurrence: { frequency: 'monthly', interval: 1, startDate: '2025-12-31' },
        };
        payableRepo.find.mockResolvedValue([january]);
        payableRepo.query.mockResolvedValueOnce([{ id: 'p-rent' }]);
        payableRepo.createQueryBuilder.mockReturnValue(createQueryBuilderMock([january]));
        subscriptionRepo.find.mockResolvedValue([]);

        const result = await service.getCommitments('ws-1', 60);

        expect(result.items).toEqual([
          expect.objectContaining({ date: '2026-01-31', amount: 900, sourceId: 'p-rent' }),
          // The 31st clamps to 28 February; 31 March is past the horizon.
          expect.objectContaining({ date: '2026-02-28', amount: 1000, sourceId: 'p-rent' }),
        ]);
        expect(result.totalCommitted).toBe(1900);
      } finally {
        vi.useRealTimers();
      }
    });

    it('places the bill an upgraded series missed on today, then goes on from it', async () => {
      vi.useFakeTimers().setSystemTime(new Date(Date.UTC(2026, 10, 16)));
      try {
        primeBalance('5000');
        // Brought over from an old flag: its last bill was paid on 7 October.
        const october = {
          id: 'p-gym',
          workspaceId: 'ws-1',
          vendor: 'ACME Gym',
          amount: '40.00',
          baseAmount: null,
          currency: 'KZT',
          status: 'paid',
          occurrenceDate: '2026-10-07',
          catchUpOnce: true,
          recurrence: { frequency: 'monthly', interval: 1, startDate: '2026-10-07' },
        };
        payableRepo.find.mockResolvedValue([]);
        payableRepo.query.mockResolvedValueOnce([{ id: 'p-gym' }]);
        payableRepo.createQueryBuilder.mockReturnValue(createQueryBuilderMock([october]));
        subscriptionRepo.find.mockResolvedValue([]);

        const result = await service.getCommitments('ws-1', 30);

        expect(result.items).toEqual([
          // The 7 November bill the job makes, owed already.
          expect.objectContaining({ date: '2026-11-16', amount: 40, isOverdue: true }),
          expect.objectContaining({ date: '2026-12-07', amount: 40, isOverdue: false }),
        ]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('goes on after a deleted newest occurrence, as the job does', async () => {
      vi.useFakeTimers().setSystemTime(new Date(Date.UTC(2026, 10, 16)));
      try {
        primeBalance('5000');
        const deleted = {
          id: 'p-water',
          workspaceId: 'ws-1',
          vendor: 'ACME Water',
          amount: '25.00',
          baseAmount: null,
          currency: 'KZT',
          occurrenceDate: '2026-11-20',
          deletedAt: new Date('2026-11-15T09:00:00Z'),
          catchUpOnce: false,
          recurrence: { frequency: 'weekly', interval: 1, startDate: '2026-11-06' },
        };
        payableRepo.find.mockResolvedValue([]);
        payableRepo.query.mockResolvedValueOnce([{ id: 'p-water' }]);
        const builder = createQueryBuilderMock([deleted]);
        payableRepo.createQueryBuilder.mockReturnValue(builder);
        subscriptionRepo.find.mockResolvedValue([]);

        const result = await service.getCommitments('ws-1', 14);

        expect(builder.withDeleted).toHaveBeenCalled();
        expect(result.items.map((item: { date: string }) => item.date)).toEqual(['2026-11-27']);
        // Only clearing the rule ends a series: the newest is picked deleted or not.
        expect(String(payableRepo.query.mock.calls[0][0])).not.toContain('deleted_at');
      } finally {
        vi.useRealTimers();
      }
    });

    it("projects a loan's bills at its schedule's amounts, the last with the whole balance (#1123)", async () => {
      vi.useFakeTimers().setSystemTime(new Date(Date.UTC(2026, 11, 1)));
      try {
        primeBalance('200000');
        // Interest-only, 100,000 at 6% for 8 months: 500 a month, then 100,500.
        const terms = {
          workspaceId: 'ws-1',
          walletId: 'wallet-loan',
          principal: '100000.00',
          startDate: '2026-11-01',
          termMonths: 8,
          paymentDay: 1,
          method: 'interest_only',
          dayCount: '30/360',
          annualRate: '6.0000',
          rateChanges: [],
          extraPayments: [],
          recurringExtra: null,
          extraMode: 'reduce_term',
        };
        const first = {
          id: 'p-loan',
          workspaceId: 'ws-1',
          vendor: 'ACME Bank Loan',
          amount: '500.00',
          baseAmount: null,
          currency: 'KZT',
          dueDate: '2026-12-01',
          occurrenceDate: '2026-12-01',
          catchUpOnce: false,
          loanWalletId: 'wallet-loan',
          recurrence: { frequency: 'monthly', interval: 1, startDate: '2026-12-01', monthDay: 1, count: 8 },
        };
        payableRepo.find.mockResolvedValue([first]);
        payableRepo.query.mockResolvedValueOnce([{ id: 'p-loan' }]);
        payableRepo.createQueryBuilder.mockReturnValue(createQueryBuilderMock([first]));
        payableRepo.manager = { getRepository: () => ({ find: vi.fn(async () => [terms]) }) };
        subscriptionRepo.find.mockResolvedValue([]);

        const result = await service.getCommitments('ws-1', 365);

        expect(result.items.map((item: { amount: number }) => item.amount)).toEqual([
          500, 500, 500, 500, 500, 500, 500, 100_500,
        ]);
        expect(result.totalCommitted).toBe(104_000);
      } finally {
        vi.useRealTimers();
      }
    });

    it('counts what is left of a partly paid bill', async () => {
      primeBalance('1000');
      payableRepo.find.mockResolvedValue([
        { id: 'p-part', vendor: 'Part Co', amount: '500', paidAmount: '200', currency: 'KZT', dueDate: formatDateOnly(commitmentDay(2)) },
        { id: 'p-settled', vendor: 'Settled Co', amount: '100', paidAmount: '100', currency: 'KZT', dueDate: formatDateOnly(commitmentDay(2)) },
      ]);
      subscriptionRepo.find.mockResolvedValue([]);

      const result = await service.getCommitments('ws-1', 10);

      expect(payableRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: expect.objectContaining({
              _value: expect.arrayContaining([PayableStatus.PARTIALLY_PAID]),
            }),
          }),
        }),
      );
      expect(result.items).toEqual([expect.objectContaining({ sourceId: 'p-part', amount: 300 })]);
    });

    describe('bills of a loan on a card (#1119)', () => {
      const terms = (walletId: string, annualRate = '12.00') => ({
        walletId,
        principal: '1200.00',
        startDate: '2025-12-20',
        termMonths: 12,
        paymentDay: 20,
        method: 'annuity',
        dayCount: '30/360',
        annualRate,
        rateChanges: [],
        extraPayments: [],
        recurringExtra: null,
        extraMode: 'reduce_term',
      });
      const schedule = buildSchedule(planInputOf(terms('w-card') as never)).rows;
      const bill = (id: string, loanWalletId: string, extra: Record<string, unknown> = {}) => ({
        id,
        workspaceId: 'ws-1',
        vendor: `ACME ${id}`,
        amount: String(schedule[0].payment),
        baseAmount: null,
        currency: 'KZT',
        dueDate: schedule[0].date,
        occurrenceDate: schedule[0].date,
        loanWalletId,
        recurrence: { frequency: 'monthly', interval: 1, startDate: schedule[0].date, monthDay: 20, count: 12 },
        ...extra,
      });
      type Account = { id: string; type: string; isActive: boolean };
      /** A loan account with no opening balance and no rows: no real balance, the plan stands. */
      const loanWallet = (name: string) => ({ name, currency: 'KZT', isActive: true, initialBalance: '0' });
      const card: Account = { id: 'w-card', type: 'credit_card', isActive: true };
      const loanAccount: Account = { id: 'w-loan', type: 'loan', isActive: true };
      let termsFind: Mock;
      let walletFind: Mock;
      let billsFind: Mock;
      let ledgerRows: Array<{ walletId: string; currency: string; date: string; net: string; count: string }> = [];

      /**
       * Open bills, the series' newest bills, the accounts and the terms there
       * are, and every bill of the loans from today on (`taken`).
       */
      const prime = (
        open: unknown[],
        newest: unknown[],
        accounts: Account[],
        loans: unknown[],
        taken: unknown[] = open,
      ) => {
        primeBalance('1800');
        payableRepo.find.mockResolvedValue(open);
        payableRepo.query.mockResolvedValueOnce(newest.map(row => ({ id: (row as { id: string }).id })));
        payableRepo.createQueryBuilder.mockReturnValue(createQueryBuilderMock(newest));
        subscriptionRepo.find.mockResolvedValue([]);
        termsFind = vi.fn(async () => loans);
        walletFind = vi.fn(async () => accounts);
        billsFind = vi.fn(async () => taken);
        const finds = new Map<unknown, Mock>([[LoanTerms, termsFind], [Payable, billsFind]]);
        payableRepo.manager = {
          getRepository: (entity: unknown) => ({
            find: finds.get(entity) ?? walletFind,
            // The loan accounts' rows, by day.
            createQueryBuilder: () => createQueryBuilderMock(ledgerRows),
          }),
        };
      };
      const of = (items: Array<{ sourceId: string }>, id: string) =>
        items.filter(item => item.sourceId === id);

      beforeEach(() => {
        vi.useFakeTimers().setSystemTime(new Date(Date.UTC(2026, 0, 15)));
      });
      afterEach(() => {
        vi.useRealTimers();
        ledgerRows = [];
      });

      it('takes only the interest of a card instalment: its debt is in the opening balance already', async () => {
        const cardBill = bill('Card', 'w-card');
        const loanBill = bill('Loan', 'w-loan');
        prime([cardBill, loanBill], [cardBill, loanBill], [card, loanAccount], [terms('w-card'), terms('w-loan')]);

        const result = await service.getCommitments('ws-1', 40);

        // Paying the card moves money from checking to the card: only its interest leaves.
        expect(of(result.items, 'Card')).toEqual([
          expect.objectContaining({ date: schedule[0].date, amount: schedule[0].interest }),
          expect.objectContaining({ date: schedule[1].date, amount: schedule[1].interest }),
        ]);
        // A loan account is not spendable money: its bills take their whole amount.
        expect(of(result.items, 'Loan')).toEqual([
          expect.objectContaining({ date: schedule[0].date, amount: schedule[0].payment }),
          expect.objectContaining({ date: schedule[1].date, amount: schedule[1].payment }),
        ]);
        // One read of the terms serves the open bills and the series, in the workspace.
        expect(termsFind).toHaveBeenCalledTimes(1);
        expect(termsFind).toHaveBeenCalledWith(
          expect.objectContaining({ where: expect.objectContaining({ workspaceId: 'ws-1' }) }),
        );
        expect(walletFind).toHaveBeenCalledWith(
          expect.objectContaining({ where: expect.objectContaining({ workspaceId: 'ws-1' }) }),
        );
      });

      it('counts a card in full when the accounts started from leave it out, and its interest when they hold it', async () => {
        const cardBill = bill('Card', 'w-card');
        prime([cardBill], [cardBill], [card], [terms('w-card')]);
        const without = await service.getCommitments('ws-1', 40, new Set(['w-checking']));
        expect(of(without.items, 'Card').map(item => (item as { amount: number }).amount)).toEqual([
          schedule[0].payment,
          schedule[1].payment,
        ]);

        prime([cardBill], [cardBill], [card], [terms('w-card')]);
        const holding = await service.getCommitments('ws-1', 40, new Set(['w-checking', 'w-card']));
        expect(of(holding.items, 'Card').map(item => (item as { amount: number }).amount)).toEqual([
          schedule[0].interest,
          schedule[1].interest,
        ]);
      });

      it('takes only the interest of a card bill kept after its reminders stopped', async () => {
        // Part paid, so it stayed when the series ended: the schedule carries the dates after it.
        const kept = bill('Kept', 'w-card', { paidAmount: '30.00', recurrence: null });
        prime([kept], [], [card], [{ ...terms('w-card'), wallet: loanWallet('ACME Card') }]);

        const result = await service.getCommitments('ws-1', 40);

        expect(result.items).toEqual([
          expect.objectContaining({ sourceId: 'Kept', amount: schedule[0].interest }),
          expect.objectContaining({ sourceId: 'w-card', date: schedule[1].date, amount: schedule[1].interest }),
        ]);
      });

      it('takes nothing for a card bill whose terms are gone: there is no interest to tell', async () => {
        const kept = bill('Kept', 'w-card', { paidAmount: '30.00', recurrence: null });
        prime([kept], [], [card], []);

        const result = await service.getCommitments('ws-1', 40);

        expect(result.items).toEqual([]);
        expect(result.totalCommitted).toBe(0);
      });

      it('takes nothing for a card bill on a day the schedule has no payment', async () => {
        const moved = bill('Moved', 'w-card', { occurrenceDate: '2026-01-21', dueDate: '2026-01-21', recurrence: null });
        prime([moved], [], [card], [terms('w-card')]);

        const result = await service.getCommitments('ws-1', 40);

        expect(of(result.items, 'Moved')).toEqual([]);
      });

      it('projects the schedule of a loan whose reminders are off, named after its account (#1812)', async () => {
        prime([], [], [loanAccount], [{ ...terms('w-loan'), wallet: loanWallet('ACME Car Loan') }]);

        const result = await service.getCommitments('ws-1', 40);

        expect(result.items).toEqual([
          expect.objectContaining({ date: schedule[0].date, amount: schedule[0].payment, label: 'ACME Car Loan', source: 'payable', sourceId: 'w-loan' }),
          expect.objectContaining({ date: schedule[1].date, amount: schedule[1].payment, label: 'ACME Car Loan', sourceId: 'w-loan' }),
        ]);
        // The bills already made of the loan are read in the workspace.
        expect(billsFind).toHaveBeenCalledWith(
          expect.objectContaining({ where: expect.objectContaining({ workspaceId: 'ws-1', loanWalletId: In(['w-loan']) }) }),
        );
      });

      it('counts each payment once whether the reminders are on or off', async () => {
        const account = loanWallet('ACME Car Loan');
        const loanBill = bill('Loan', 'w-loan', { vendor: 'ACME Car Loan' });
        prime([loanBill], [loanBill], [loanAccount], [{ ...terms('w-loan'), wallet: account }]);
        const on = await service.getCommitments('ws-1', 40);
        prime([], [], [loanAccount], [{ ...terms('w-loan'), wallet: account }]);
        const off = await service.getCommitments('ws-1', 40);

        const seen = (items: Array<{ date: string; amount: number; label: string }>) =>
          items.map(({ date, amount, label }) => ({ date, amount, label }));
        expect(seen(on.items)).toHaveLength(2);
        expect(seen(off.items)).toEqual(seen(on.items));
        expect(off.totalCommitted).toBe(on.totalCommitted);
      });

      it('leaves out a payment day that already has a bill of the loan, paid early or not', async () => {
        const paidEarly = bill('Paid', 'w-loan', { status: 'paid', recurrence: null });
        prime([], [], [loanAccount], [{ ...terms('w-loan'), wallet: loanWallet('ACME Car Loan') }], [paidEarly]);

        const result = await service.getCommitments('ws-1', 40);

        expect(result.items.map((item: { date: string }) => item.date)).toEqual([schedule[1].date]);
      });

      describe('with a real balance, as the loan card reads it', () => {
        const owing = (initialBalance: string, extra: Record<string, unknown> = {}) => ({
          ...terms('w-loan'),
          wallet: { ...loanWallet('ACME Car Loan'), id: 'w-loan', initialBalance, ...extra },
        });
        const seen = (items: Array<{ date: string; amount: number }>) =>
          items.map(({ date, amount }) => ({ date, amount }));
        /**
         * What the card says is left to pay when `owed` is owed on the clock's
         * day, with the payment dates after `pastUntil`.
         */
        const left = (owed: number, loan: object = terms('w-loan'), pastUntil = '2026-01-15') => {
          const projection = projectSchedule(planInputOf(loan as never), pastUntil, owed);
          return projection?.rows ?? [];
        };
        /** The projection's own payments, date by date: they add up to what is owed. */
        const asked = (rows: ReturnType<typeof left>) =>
          rows.map(row => ({ date: row.date, amount: row.payment + row.extra }));
        const principalOf = (rows: ReturnType<typeof left>) =>
          Math.round(rows.reduce((sum, row) => sum + row.principal + row.extra, 0) * 100) / 100;

        it('asks for nothing once the loan is paid off', async () => {
          ledgerRows = [{ walletId: 'w-loan', currency: 'KZT', date: '2026-01-10', net: '1200', count: '1' }];
          prime([], [], [loanAccount], [owing('-1200')]);

          const result = await service.getCommitments('ws-1', 365);

          expect(result.items).toEqual([]);
        });

        it('stops on the payoff date the card shows when the loan is ahead of plan', async () => {
          const rows = left(150);
          expect(rows.length).toBeLessThan(schedule.length);
          prime([], [], [loanAccount], [owing('-150')]);

          const result = await service.getCommitments('ws-1', 365);

          expect(seen(result.items)).toEqual(asked(rows));
          expect(principalOf(rows)).toBe(150);
        });

        it('asks the lower payment of a loan ahead of plan whose extra payments lower it', async () => {
          const loan = { ...owing('-600'), extraMode: 'reduce_payment' };
          const rows = left(600, loan);
          // Paid down to half, it still ends on the plan's last date, paying less each time.
          expect(rows.at(-1)?.date).toBe(schedule.at(-1)?.date);
          expect(rows[0].payment).toBeLessThan(schedule[1].payment);
          prime([], [], [loanAccount], [loan]);

          const result = await service.getCommitments('ws-1', 365);

          expect(seen(result.items)).toEqual(asked(rows));
          expect(principalOf(rows)).toBe(600);
        });

        it('asks what finishes the real debt on time when the loan is behind plan', async () => {
          // Nothing paid yet against 1,200 borrowed, a month after the first payment date.
          vi.setSystemTime(new Date(Date.UTC(2026, 1, 15, 12)));
          const rows = left(1200, terms('w-loan'), '2026-02-15');
          expect(rows[0].payment).toBeGreaterThan(schedule[1].payment);
          prime([], [], [loanAccount], [owing('-1200')]);

          const result = await service.getCommitments('ws-1', 365);

          expect(seen(result.items)).toEqual(asked(rows));
          expect(principalOf(rows)).toBe(1200);
        });

        it('still asks for a payment due today (#1978 review)', async () => {
          // The clock stands on the second payment date, the debt as the plan left it after the first.
          vi.setSystemTime(new Date(Date.UTC(2026, 1, 20, 12)));
          expect(schedule[1].date).toBe('2026-02-20');
          const owed = schedule[0].balance;
          const rows = left(owed, terms('w-loan'), '2026-02-19');
          expect(rows[0].date).toBe('2026-02-20');
          prime([], [], [loanAccount], [owing(String(-owed))]);

          const result = await service.getCommitments('ws-1', 365);

          expect(seen(result.items)[0]).toEqual({ date: '2026-02-20', amount: schedule[1].payment });
          expect(seen(result.items)).toEqual(asked(rows));
        });

        it('asks once, for what is left with its interest, when less than a payment is owed', async () => {
          const [only, ...none] = left(50);
          expect(none).toEqual([]);
          prime([], [], [loanAccount], [owing('-50')]);

          const result = await service.getCommitments('ws-1', 365);

          expect(seen(result.items)).toEqual([{ date: only.date, amount: only.payment + only.extra }]);
          expect(only.payment).toBeGreaterThan(50);
        });

        it('leaves out an archived loan account', async () => {
          prime([], [], [{ ...loanAccount, isActive: false }], [owing('-1200', { isActive: false })]);

          const result = await service.getCommitments('ws-1', 365);

          expect(result.items).toEqual([]);
        });
      });

      it('takes only the interest of a card instalment plan with no reminders', async () => {
        prime([], [], [card], [{ ...terms('w-card'), wallet: loanWallet('ACME Card') }]);

        const result = await service.getCommitments('ws-1', 40);

        expect(result.items.map((item: { amount: number }) => item.amount)).toEqual([
          schedule[0].interest,
          schedule[1].interest,
        ]);
      });

      it('leaves out the coming bills of an interest-free card', async () => {
        const cardBill = bill('Card', 'w-card', { status: 'paid', dueDate: null });
        prime([], [cardBill], [card], [terms('w-card', '0.00')]);

        const result = await service.getCommitments('ws-1', 40);

        expect(result.items).toEqual([]);
      });

      it('counts an archived card in full: its debt is not in the opening balance', async () => {
        const cardBill = bill('Card', 'w-card');
        prime([cardBill], [cardBill], [{ ...card, isActive: false }], [terms('w-card')]);

        const result = await service.getCommitments('ws-1', 40);

        expect(of(result.items, 'Card').map(item => (item as { amount: number }).amount)).toEqual([
          schedule[0].payment,
          schedule[1].payment,
        ]);
      });
    });

    it('projects monthly subscriptions with month-end clamping and flags the shortfall', async () => {
      vi.useFakeTimers().setSystemTime(new Date(Date.UTC(2026, 0, 15)));
      try {
        primeBalance('250');
        payableRepo.find.mockResolvedValue([]);
        subscriptionRepo.find.mockResolvedValue([
          {
            id: 'sub-1',
            vendorName: 'Hosting',
            amount: '100',
            currency: 'KZT',
            frequency: 'monthly',
            nextChargeDate: '2025-12-31',
          },
        ]);

        const result = await service.getCommitments('ws-1', 90);

        // A stale next-charge date rolls forward; Jan 31 + 1 month clamps to Feb 28.
        expect(result.items.map(item => item.date)).toEqual([
          '2026-01-31',
          '2026-02-28',
          '2026-03-31',
        ]);
        expect(result.totalCommitted).toBe(300);
        expect(result.shortfallDate).toBe('2026-03-31');
        expect(result.lowestBalance).toBe(-50);
      } finally {
        vi.useRealTimers();
      }
    });

    it("leaves out a charge already paid ahead, but not one a past period's payment was recorded against (#601)", async () => {
      vi.useFakeTimers().setSystemTime(new Date(Date.UTC(2026, 10, 5)));
      try {
        primeBalance('1000');
        payableRepo.find.mockResolvedValue([]);
        const cloud = { vendorName: 'ACME Cloud', amount: '100', currency: 'KZT', frequency: 'monthly', nextChargeDate: '2026-11-20' };
        subscriptionRepo.find.mockResolvedValue([
          { ...cloud, id: 'paid-ahead' },
          { ...cloud, id: 'paid-late' },
          { ...cloud, id: 'october-unpaid' },
        ]);
        chargeRepo.find.mockResolvedValue([
          // Paid on 5 Nov for the 20 Nov charge, after paying October's on its day.
          { subscriptionId: 'paid-ahead', chargeDate: '2026-11-05', expectedDate: '2026-11-20' },
          { subscriptionId: 'paid-ahead', chargeDate: '2026-10-20', expectedDate: '2026-10-20' },
          // October's payment, posted a day late and recorded against 20 Nov.
          { subscriptionId: 'paid-late', chargeDate: '2026-10-21', expectedDate: '2026-11-20' },
          // Nearest the 20 Nov charge, but October's has no payment: this is October's, late.
          { subscriptionId: 'october-unpaid', chargeDate: '2026-11-08', expectedDate: '2026-11-20' },
        ]);

        const result = await service.getCommitments('ws-1', 60);

        const datesOf = (id: string) =>
          result.items.filter(item => item.sourceId === id).map(item => item.date);
        expect(datesOf('paid-ahead')).toEqual(['2026-12-20']);
        expect(datesOf('paid-late')).toEqual(['2026-11-20', '2026-12-20']);
        expect(datesOf('october-unpaid')).toEqual(['2026-11-20', '2026-12-20']);
        // This workspace's payments, 19 months back: an annual charge paid early last year included.
        expect(chargeRepo.find).toHaveBeenCalledWith(
          expect.objectContaining({
            where: expect.objectContaining({ workspaceId: 'ws-1', chargeDate: MoreThanOrEqual('2025-04-05') }),
          }),
        );
      } finally {
        chargeRepo.find.mockResolvedValue([]);
        vi.useRealTimers();
      }
    });

    it('clamps an absurd horizon instead of projecting a decade of days', async () => {
      primeBalance('0');
      payableRepo.find.mockResolvedValue([]);
      subscriptionRepo.find.mockResolvedValue([]);

      const result = await service.getCommitments('ws-1', 10_000);

      expect(result.horizonDays).toBe(365);
      expect(result.days).toHaveLength(365);
    });
  });

  describe('getMonthlyCashFlow', () => {
    beforeEach(() => {
      vi.useFakeTimers({ now: new Date('2026-03-15T12:00:00Z'), doNotFake: ['nextTick'] });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('zero-fills every month of the 12m window and converts currencies', async () => {
      const qb = createQueryBuilderMock([
        { date: '2026-01', currency: 'KZT', income: '1000', expense: '400' },
        { date: '2026-01', currency: 'USD', income: '10', expense: '0' },
        { date: '2025-06', currency: 'KZT', income: '0', expense: '250.5' },
      ]);
      transactionRepo.createQueryBuilder.mockReturnValue(qb);
      exchangeRatesService.getRateOrNull.mockResolvedValue(500);

      const result = await service.getMonthlyCashFlow('ws-1', '12m');

      expect(qb.where).toHaveBeenCalledWith('t.workspaceId = :workspaceId', {
        workspaceId: 'ws-1',
      });
      expect(result.currency).toBe('KZT');
      expect(result.since).toBe('2025-04-01');
      expect(result.endDate).toBe('2026-03-31');
      expect(result.points).toHaveLength(12);
      expect(result.points[0]).toEqual({ month: '2025-04', income: 0, expense: 0, net: 0 });
      expect(result.points.find(point => point.month === '2026-01')).toEqual({
        month: '2026-01',
        income: 6000,
        expense: 400,
        net: 5600,
      });
      expect(result.totals).toEqual({ income: 6000, expense: 650.5, net: 5349.5 });
    });

    it('ends the window at a picked month instead of the current one', async () => {
      const qb = createQueryBuilderMock([
        { date: '2025-06', currency: 'KZT', income: '300', expense: '100' },
      ]);
      transactionRepo.createQueryBuilder.mockReturnValue(qb);

      const result = await service.getMonthlyCashFlow('ws-1', '12m', '2025-06');

      expect(result.since).toBe('2024-07-01');
      expect(result.endDate).toBe('2025-06-30');
      expect(result.points).toHaveLength(12);
      expect(result.points.at(-1)).toEqual({
        month: '2025-06',
        income: 300,
        expense: 100,
        net: 200,
      });
    });

    it('returns no points when the window has no transactions', async () => {
      transactionRepo.createQueryBuilder.mockReturnValue(createQueryBuilderMock([]));

      const result = await service.getMonthlyCashFlow('ws-1', 'this_year');

      expect(result.points).toEqual([]);
      expect(result.totals).toEqual({ income: 0, expense: 0, net: 0 });
    });

    it('starts all-time at the earliest transaction month', async () => {
      const earliestQb = createQueryBuilderMock({ earliestTransactionDate: '2025-11-20' });
      const sumsQb = createQueryBuilderMock([
        { date: '2025-12', currency: 'KZT', income: '100', expense: '0' },
      ]);
      transactionRepo.createQueryBuilder.mockReturnValueOnce(earliestQb).mockReturnValue(sumsQb);

      const result = await service.getMonthlyCashFlow('ws-1', 'all');

      expect(result.points.map(point => point.month)).toEqual([
        '2025-11',
        '2025-12',
        '2026-01',
        '2026-02',
        '2026-03',
      ]);
    });

    it('returns an empty response for all-time when the workspace has no transactions (no sums query)', async () => {
      const earliestQb = createQueryBuilderMock({ earliestTransactionDate: null });
      transactionRepo.createQueryBuilder.mockReturnValue(earliestQb);

      const result = await service.getMonthlyCashFlow('ws-1', 'all');

      expect(result).toEqual({
        range: 'all',
        currency: 'KZT',
        since: null,
        endDate: null,
        totals: { income: 0, expense: 0, net: 0 },
        points: [],
        notCountedRates: [],
      });
      expect(earliestQb.getRawMany).not.toHaveBeenCalled();
    });
  });

  describe('month-scoped queues', () => {
    const july = {
      since: new Date(2026, 6, 1),
      endDate: new Date(2026, 6, 31, 23, 59, 59, 999),
    };

    const primeDataHealth = () => {
      const uncategorizedTxQb = createQueryBuilderMock(3);
      const unconfirmedQb = createQueryBuilderMock(0);
      const duplicatesQb = createQueryBuilderMock(0);
      const cashQb = createQueryBuilderMock([{ currency: 'KZT', amount: '10' }]);
      const pendingReceiptQb = createQueryBuilderMock(0);
      const warningsQb = createQueryBuilderMock(2);
      transactionRepo.createQueryBuilder
        .mockReturnValueOnce(uncategorizedTxQb)
        .mockReturnValueOnce(unconfirmedQb)
        .mockReturnValueOnce(duplicatesQb)
        .mockReturnValueOnce(cashQb);
      receiptRepo.createQueryBuilder.mockReturnValueOnce(pendingReceiptQb);
      statementRepo.createQueryBuilder.mockReturnValue(warningsQb);
      statementRepo.count.mockResolvedValue(0);
      statementRepo.findOne.mockResolvedValue({ createdAt: new Date('2026-08-02T10:00:00Z') });
      return { uncategorizedTxQb, unconfirmedQb, cashQb, pendingReceiptQb, warningsQb };
    };

    it('getDataHealth counts only items dated inside the picked month', async () => {
      const { uncategorizedTxQb, unconfirmedQb, cashQb, pendingReceiptQb, warningsQb } =
        primeDataHealth();
      const inJuly = [
        'BETWEEN :windowSince AND :windowEnd',
        { windowSince: july.since, windowEnd: july.endDate },
      ];

      const result = await (service as any).getDataHealth('ws-1', july);

      expect(statementRepo.count).toHaveBeenCalledWith({
        where: expect.objectContaining({ createdAt: Between(july.since, july.endDate) }),
      });
      expect(uncategorizedTxQb.andWhere).toHaveBeenCalledWith(`t.transactionDate ${inJuly[0]}`, inJuly[1]);
      expect(unconfirmedQb.andWhere).toHaveBeenCalledWith(`t.transactionDate ${inJuly[0]}`, inJuly[1]);
      expect(cashQb.andWhere).toHaveBeenCalledWith(`t.transactionDate ${inJuly[0]}`, inJuly[1]);
      expect(pendingReceiptQb.andWhere).toHaveBeenCalledWith(
        `receipt.receivedAt ${inJuly[0]}`,
        inJuly[1],
      );
      // Parsing warnings count every month: the dashboard's link lists all of them.
      expect(warningsQb.andWhere).not.toHaveBeenCalledWith(`s.createdAt ${inJuly[0]}`, inJuly[1]);
      // The "never uploaded" empty state must not depend on the picked month.
      expect(statementRepo.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { workspaceId: 'ws-1', deletedAt: IsNull() } }),
      );
      expect(result).toMatchObject({
        uncategorizedTransactions: 3,
        parsingWarnings: 2,
        unapprovedCash: 10,
        lastUploadDate: '2026-08-02T10:00:00.000Z',
        // An upload of any month is data enough (#1754): no other lookup is needed.
        hasData: true,
      });
    });

    it('getDataHealth without a window keeps live all-time totals', async () => {
      const { uncategorizedTxQb } = primeDataHealth();

      await (service as any).getDataHealth('ws-1', null);

      expect(statementRepo.count).not.toHaveBeenCalledWith({
        where: expect.objectContaining({ createdAt: expect.anything() }),
      });
      expect(uncategorizedTxQb.andWhere).not.toHaveBeenCalledWith(
        expect.stringContaining('BETWEEN :windowSince'),
        expect.anything(),
      );
    });

    it('getDashboard scopes queues to the month only in month mode', async () => {
      vi.spyOn(service as any, 'getSnapshot').mockResolvedValue({ income30d: 1, expense30d: 0, missingRates: [] });
      vi.spyOn(service as any, 'getMemberRole').mockResolvedValue('member');
      vi.spyOn(service as any, 'getCashFlow').mockResolvedValue([]);
      vi.spyOn(service as any, 'getTopMerchants').mockResolvedValue([]);
      vi.spyOn(service as any, 'getTopCategories').mockResolvedValue([]);
      vi.spyOn(service as any, 'getRecentTransactions').mockResolvedValue([]);
      const actions = vi.spyOn(service as any, 'getActions').mockResolvedValue([]);
      const health = vi.spyOn(service as any, 'getDataHealth').mockResolvedValue({});

      await service.getDashboard('user-1', 'ws-1', 'month', '2026-07-01');
      const expected = createExpectedMonthWindow('2026-07-01T00:00:00');
      expect(actions).toHaveBeenLastCalledWith('user-1', 'ws-1', expected);
      expect(health).toHaveBeenLastCalledWith('ws-1', expected);

      await service.getDashboard('user-1', 'ws-1', '30d', '2026-07-15');
      expect(actions).toHaveBeenLastCalledWith('user-1', 'ws-1', null);
      expect(health).toHaveBeenLastCalledWith('ws-1', null);
    });
  });

  describe('getTrends for a picked month', () => {
    const daily = (date: string) => new Map([[date, { date, income: 100, expense: 40 }]]);
    const trendRows = {
      daily: daily('2026-02-10'),
      categories: [{ name: 'Utilities', color: null, icon: null, amount: 40, count: 1 }],
      counterparties: [],
      totals: { income: 100, expense: 40, rows: 2 },
      notCountedRates: [],
    };

    beforeEach(() => {
      vi.useFakeTimers({ now: new Date('2026-03-19T12:00:00Z'), doNotFake: ['nextTick'] });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('uses the whole past month, never auto-shifts and has no forecast', async () => {
      const trendData = vi.spyOn(service as any, 'getTrendData').mockResolvedValue(trendRows);
      const forecast = vi.spyOn(service as any, 'computeForecast');
      const latest = vi.spyOn(service as any, 'getLatestTransactionDate');

      const result = await service.getTrends('ws-1', 30, '2026-02');

      expect(trendData).toHaveBeenCalledWith(
        'ws-1',
        new Date(2026, 1, 1),
        new Date(2026, 1, 28, 23, 59, 59, 999),
        28,
        null,
      );
      expect(result.dailyTrend).toHaveLength(28);
      expect(result.dailyTrend[9]).toEqual({ date: '2026-02-10', income: 100, expense: 40 });
      expect(result.forecast).toEqual([]);
      expect(result.effectiveSince).toBeUndefined();
      expect(forecast).not.toHaveBeenCalled();
      expect(latest).not.toHaveBeenCalled();
    });

    it('stops the current month at today and forecasts ahead', async () => {
      const trendData = vi.spyOn(service as any, 'getTrendData').mockResolvedValue({
        ...trendRows,
        daily: daily('2026-03-02'),
      });
      vi
        .spyOn(service as any, 'computeForecast')
        .mockResolvedValue([{ date: '2026-03-20', income: 1, expense: 1 }]);

      const result = await service.getTrends('ws-1', 30, '2026-03');

      expect(trendData).toHaveBeenCalledWith(
        'ws-1',
        new Date(2026, 2, 1),
        new Date(2026, 2, 19, 23, 59, 59, 999),
        31,
        null,
      );
      expect(result.dailyTrend).toHaveLength(19);
      expect(result.forecast).toEqual([{ date: '2026-03-20', income: 1, expense: 1 }]);
    });

    it('forecasts a month of 31 days a week ahead, counting the days nothing was spent', async () => {
      // Three purchases of 1,000 in a month: about 100 a day, not 1,000.
      vi.spyOn(service as any, 'getWorkspaceCurrency').mockResolvedValue('EUR');
      vi.spyOn(service as any, 'sumCashFlowByBucket').mockResolvedValue(
        new Map(
          ['2026-11-20', '2026-12-01', '2026-12-10'].map(date => [date, { date, income: 0, expense: 1000 }]),
        ),
      );

      const forecast = await (service as any).computeForecast(
        'ws-1',
        [{ date: '2026-12-15', income: 0, expense: 0 }],
        { since: new Date(2026, 11, 1), endDate: new Date(2026, 11, 15, 23, 59) },
        31,
      );

      expect(forecast).toHaveLength(7);
      // 3,000 over the last 30 days: the week ahead is about 700, not 7,000 or 0.
      const week = forecast.reduce((sum: number, day: { expense: number }) => sum + day.expense, 0);
      expect(week).toBeGreaterThan(400);
      expect(week).toBeLessThan(1000);
    });
  });

  describe('rows whose day has no rate (#1116)', () => {
    // A 2023 salary in EUR: EUR has a rate today, but none for that day.
    const salary = { currency: 'EUR', day: '2023-05-10', date: '2023-05-10', name: 'ACME Corp' };
    const rateOnlyToday = async (_from: string, _to: string, date?: string) =>
      date === salary.day ? null : 1.1;

    beforeEach(() => {
      workspaceRepo.findOne.mockResolvedValue({ currency: 'USD' });
      exchangeRatesService.getRateOrNull.mockImplementation(rateOnlyToday);
    });

    it('getSnapshot names the currency it left out', async () => {
      transactionRepo.createQueryBuilder
        .mockReturnValueOnce(
          createQueryBuilderMock([{ ...salary, income: '12000', expense: '0', unapprovedCash: '0' }]),
        )
        .mockReturnValueOnce(createQueryBuilderMock([]));
      payableRepo.createQueryBuilder.mockReturnValue(createQueryBuilderMock([]));

      const result = await (service as any).getSnapshot(
        'ws-1',
        new Date('2023-05-01'),
        new Date('2023-05-31'),
      );

      expect(result.income30d).toBeNull();
      // Left out, not counted at face value: the two lists stay apart.
      expect(result.notCountedRates).toEqual([salary.currency]);
      expect(result.missingRates).toEqual([]);
    });

    it("getDashboard adds the cards' misses to the snapshot's list", async () => {
      vi.spyOn(service as any, 'getSnapshot').mockResolvedValue({
        income30d: 1,
        expense30d: 0,
        missingRates: ['XTS'],
        notCountedRates: [],
      });
      vi.spyOn(service as any, 'getMemberRole').mockResolvedValue(WorkspaceRole.OWNER);
      for (const method of ['getCashFlow', 'getTopMerchants', 'getRecentTransactions', 'getActions']) {
        vi.spyOn(service as any, method).mockResolvedValue([]);
      }
      vi.spyOn(service as any, 'getDataHealth').mockResolvedValue({});
      vi.spyOn(service as any, 'getTopCategories').mockImplementation(async () => {
        const convert = await service.dayConverter('USD', [salary], 'ws-1');
        convert('100', salary.currency, salary.day);
        return [];
      });

      const result = await service.getDashboard('user-1', 'ws-1', 'month', '2023-05-15');

      expect(result.snapshot.missingRates).toEqual(['XTS']);
      expect(result.snapshot.notCountedRates).toEqual([salary.currency]);
    });

    it('getMonthlyCashFlow returns the currencies it left out', async () => {
      transactionRepo.createQueryBuilder.mockReturnValue(
        createQueryBuilderMock([{ ...salary, date: '2023-05', income: '12000', expense: '0' }]),
      );

      const result = await service.getMonthlyCashFlow('ws-1', '12m', '2023-05');

      expect(result.totals.income).toBeNull();
      expect(result.notCountedRates).toEqual([salary.currency]);
    });

    it('getMonthlyCashFlow returns none when every row has its rate', async () => {
      exchangeRatesService.getRateOrNull.mockResolvedValue(1.1);
      transactionRepo.createQueryBuilder.mockReturnValue(
        createQueryBuilderMock([{ ...salary, date: '2023-05', income: '100', expense: '0' }]),
      );

      const result = await service.getMonthlyCashFlow('ws-1', '12m', '2023-05');

      expect(result.totals.income).toBeCloseTo(110);
      expect(result.notCountedRates).toEqual([]);
    });

    it('getRecentTransactions answers an unrated row with no amount, never 0', async () => {
      transactionRepo.createQueryBuilder.mockReturnValue(
        createQueryBuilderMock([
          {
            ...salary,
            id: 'tx-1',
            transactionType: 'expense',
            moved: '120',
            statementId: 'st-1',
          },
        ]),
      );

      const [row] = await (service as any).getRecentTransactions(
        'ws-1',
        new Date('2023-05-01'),
        new Date('2023-05-31'),
        null,
      );

      expect(row.amount).toBeNull();
    });

    it('getTrends returns the currencies it left out', async () => {
      transactionRepo.createQueryBuilder.mockReturnValue(
        createQueryBuilderMock([{ ...salary, income: '12000', expense: '0', amount: '12000', count: '1' }]),
      );

      const result = await service.getTrends('ws-1', 30, '2023-05');

      expect(result.sources.statements.income).toBeNull();
      expect(result.notCountedRates).toEqual([salary.currency]);
    });

    it("keeps each endpoint's list its own, not its caller's", async () => {
      exchangeRatesService.getRateOrNull.mockResolvedValue(1.1);
      transactionRepo.createQueryBuilder.mockImplementation(() => createQueryBuilderMock([]));
      payableRepo.createQueryBuilder.mockImplementation(() => createQueryBuilderMock([]));
      vi.spyOn(service as any, 'getMemberRole').mockResolvedValue(WorkspaceRole.OWNER);
      vi.spyOn(service as any, 'getActions').mockResolvedValue([]);
      vi.spyOn(service as any, 'getDataHealth').mockResolvedValue({});

      const cashFlow = service.getMonthlyCashFlow('ws-1', '12m', '2023-05');
      const trends = service.getTrends('ws-1', 30, '2023-05');
      const dashboard = service.getDashboard('user-1', 'ws-1', 'month', '2023-05-15');
      // The caller converts something of its own meanwhile.
      noteLeftOutRate('LEAK');
      noteMissingRate('LEAK');

      expect((await cashFlow).notCountedRates).toEqual([]);
      expect((await trends).notCountedRates).toEqual([]);
      const { snapshot } = await dashboard;
      expect(snapshot.notCountedRates).toEqual([]);
      expect(snapshot.missingRates).toEqual([]);
    });
  });
});
