import { TransactionType } from '@/entities/transaction.entity';
import { resetWorkspaceZoneCache } from '@/common/utils/workspace-time-zone.util';
import { buildReportsService } from './helpers/build-reports-service';

const createQueryBuilderMock = (transactions: any[]) => {
  const queryBuilder = {
    leftJoinAndSelect: vi.fn().mockReturnThis(),
    leftJoin: vi.fn().mockReturnThis(),
    addSelect: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    take: vi.fn().mockReturnThis(),
    getMany: vi.fn().mockResolvedValue(transactions),
  };

  return queryBuilder;
};

describe('ReportsService top categories report', () => {
  it('aggregates categories, banks, and counterparties', async () => {
    const transactions = [
      {
        id: 'tx-1',
        amount: '1200',
        transactionType: TransactionType.EXPENSE,
        counterpartyName: 'Anthropic',
        transactionDate: new Date('2026-02-01T00:00:00Z'),
        category: { id: 'cat-1', name: 'Software' },
        statement: { bankName: 'Kaspi' },
      },
      {
        id: 'tx-2',
        amount: '800',
        transactionType: TransactionType.EXPENSE,
        counterpartyName: 'GitHub',
        transactionDate: new Date('2026-02-02T00:00:00Z'),
        category: { id: 'cat-1', name: 'Software' },
        statement: { bankName: 'Kaspi' },
      },
      {
        id: 'tx-3',
        amount: '500',
        transactionType: TransactionType.INCOME,
        counterpartyName: 'Client A',
        transactionDate: new Date('2026-02-03T00:00:00Z'),
        category: { id: 'cat-2', name: 'Sales' },
        statement: { bankName: 'Bereke' },
      },
    ];

    const queryBuilder = createQueryBuilderMock(transactions);
    const transactionRepository = {
      createQueryBuilder: vi.fn().mockReturnValue(queryBuilder),
    };

    const service = buildReportsService({ transactionRepository });

    const result = await service.getTopCategoriesReport('ws-1', {
      limit: 10,
      type: 'all',
    } as any);

    expect(result.categories[0]).toMatchObject({
      name: 'Software',
      amount: 2000,
      transactions: 2,
    });
    expect(result.banks[0]).toMatchObject({
      bankName: 'Kaspi',
      amount: 2000,
      statements: 2,
    });
    expect(result.counterparties[0]).toMatchObject({
      name: 'Anthropic',
      amount: 1200,
    });
    expect(result.totals).toMatchObject({
      income: 500,
      expense: 2000,
      transactions: 3,
    });
    expect(queryBuilder.where).toHaveBeenCalledWith('transaction.workspaceId = :workspaceId', {
      workspaceId: 'ws-1',
    });
  });
});

describe('top categories report with a repayment linked to an expense (#1813)', () => {
  it('nets the repayment against the expense’s counterparty, so the shares add up to 100%', async () => {
    const store = 'ACME Store';
    const expense = {
      id: 'tx-expense',
      amount: '100',
      debit: '100',
      currency: 'EUR',
      transactionType: TransactionType.EXPENSE,
      counterpartyName: store,
      isPrivate: false,
      ownerMemberId: null,
      transactionDate: new Date('2026-03-10T00:00:00Z'),
      category: { id: 'cat-1', name: 'Shopping', type: 'expense' },
      statement: { bankName: 'Example Bank' },
    };
    const repayment = {
      id: 'tx-repayment',
      amount: '60',
      credit: '60',
      currency: 'EUR',
      transactionType: TransactionType.INCOME,
      counterpartyName: 'Member One',
      isPrivate: false,
      ownerMemberId: null,
      reimbursementOfId: expense.id,
      reimbursementOf: expense,
      transactionDate: new Date('2026-03-12T00:00:00Z'),
      category: { id: 'cat-1', name: 'Shopping', type: 'expense' },
      statement: null,
    };
    const service = buildReportsService({
      transactionRepository: {
        createQueryBuilder: vi.fn().mockReturnValue(createQueryBuilderMock([expense, repayment])),
      },
    });

    const result = await service.getTopCategoriesReport('ws-1', {
      limit: 10,
      dateFrom: '2026-03-01',
      dateTo: '2026-03-31',
    } as any);

    expect(result.counterparties.map(row => [row.name, row.amount, row.percentage])).toEqual([
      [store, 40, 100],
    ]);
  });
});

describe('top categories default range', () => {
  const zone = process.env.TZ;
  afterEach(() => {
    process.env.TZ = zone;
    vi.useRealTimers();
  });

  const reportFor = async (query: Record<string, unknown>, timeZone = 'UTC') => {
    resetWorkspaceZoneCache();
    const workspaces = { findOne: vi.fn(async () => ({ settings: { timeZone } })) };
    const service = buildReportsService({
      transactionRepository: {
        createQueryBuilder: vi.fn().mockReturnValue(createQueryBuilderMock([])),
        manager: { getRepository: () => workspaces },
      },
    });
    return service.getTopCategoriesReport('ws-1', { limit: 10, type: 'all', ...query } as any);
  };

  it("ends on the workspace's today, not UTC's", async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-04-01T22:00:00Z'));
    const result = await reportFor({}, 'Pacific/Kiritimati');
    expect(result.period).toEqual({ from: '2026-03-03', to: '2026-04-02' });
  });

  it('starts 30 calendar days back whatever the server zone does in between', async () => {
    // Berlin leaves summer time inside this window.
    process.env.TZ = 'Europe/Berlin';
    const result = await reportFor({ dateTo: '2026-10-30' });
    expect(result.period).toEqual({ from: '2026-09-30', to: '2026-10-30' });
  });
});
