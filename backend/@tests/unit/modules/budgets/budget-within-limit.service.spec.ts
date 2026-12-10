import { BudgetPeriodType, BudgetRolloverMode } from '@/entities/budget.entity';
import { computePeriodRange } from '@/modules/budgets/budget-period.util';
import { BudgetWithinLimitService } from '@/modules/budgets/budget-within-limit.service';

describe('BudgetWithinLimitService rollover', () => {
  const budget = {
    id: 'budget-1',
    workspaceId: 'workspace-1',
    categoryId: 'food',
    limitAmount: 100,
    limitHistory: [],
    currency: 'USD',
    periodType: BudgetPeriodType.WEEKLY,
    rolloverMode: BudgetRolloverMode.CARRY,
    startsOn: null,
    endsOn: null,
  };
  // Two weeks in the window: Mon 4 May and Mon 11 May 2026, 200 spent in each.
  const rows = [
    { id: 'tx-1', date: '2026-05-05', categoryId: 'food', currency: 'USD', amount: '200' },
    { id: 'tx-2', date: '2026-05-12', categoryId: 'food', currency: 'USD', amount: '200' },
  ];

  it('reads the history once and carries it forward through the window', async () => {
    const budgets = {
      categoryIdsFor: vi.fn(async () => ['food']),
      periodRange: vi.fn(async (_budget: unknown, at: Date) =>
        computePeriodRange(BudgetPeriodType.WEEKLY, at),
      ),
      // The week before the window overspent by 50; the first window week spent its 200.
      previousPeriodsSpent: vi.fn(async () => [
        { limit: 100, spent: 150, end: new Date(2026, 4, 3) },
        { limit: 100, spent: 200, end: new Date(2026, 4, 10) },
      ]),
      computeSpending: vi.fn(),
      rateOrNull: vi.fn(async () => 1),
    };
    const query = {
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      addOrderBy: vi.fn().mockReturnThis(),
      getRawMany: vi.fn(async () => rows),
    };
    const service = new BudgetWithinLimitService(
      { find: vi.fn(async () => [budget]) } as never,
      { createQueryBuilder: vi.fn(() => query) } as never,
      budgets as never,
    );

    const within = await service.withinLimitSpending(
      'workspace-1',
      new Date(2026, 4, 4),
      new Date(2026, 4, 17),
    );

    // Week 1: 100 − 50 = 50 of room. Week 2: 100 + (50 − 200) = −50, none.
    expect(within).toEqual([expect.objectContaining({ transactionId: 'tx-1', amount: 50 })]);
    expect(budgets.previousPeriodsSpent).toHaveBeenCalledTimes(1);
    expect(budgets.previousPeriodsSpent).toHaveBeenCalledWith(budget, ['food'], new Date(2026, 4, 11));
  });

  it('keeps the rows of a period whose carried room is unknown, naming the currency', async () => {
    const budgets = {
      categoryIdsFor: vi.fn(async () => ['food']),
      periodRange: vi.fn(async (_budget: unknown, at: Date) =>
        computePeriodRange(BudgetPeriodType.WEEKLY, at),
      ),
      previousPeriodsSpent: vi.fn(async () => [
        {
          limit: 100,
          spent: 0,
          unrated: true,
          missing: [{ currency: 'XTS', firstDay: '2026-04-28' }],
          end: new Date(2026, 4, 3),
        },
      ]),
      computeSpending: vi.fn(),
      rateOrNull: vi.fn(async () => 1),
    };
    const query: any = {};
    for (const method of ['select', 'addSelect', 'where', 'andWhere', 'orderBy', 'addOrderBy']) {
      query[method] = vi.fn(() => query);
    }
    query.getRawMany = vi.fn(async () => rows.slice(0, 1));
    const service = new BudgetWithinLimitService(
      { find: vi.fn(async () => [budget]) } as never,
      { createQueryBuilder: vi.fn(() => query) } as never,
      budgets as never,
    );

    const within = await service.withinLimitSpending(
      'workspace-1',
      new Date(2026, 4, 4),
      new Date(2026, 4, 10),
    );

    expect(within).toEqual([
      expect.objectContaining({ transactionId: 'tx-1', amount: null }),
    ]);
    expect(within[0].missing).toContain('XTS');
  });
});
