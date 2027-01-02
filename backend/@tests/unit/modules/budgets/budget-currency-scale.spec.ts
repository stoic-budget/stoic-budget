import { BudgetPeriodType, BudgetRolloverMode } from '@/entities/budget.entity';
import { measurePeriods } from '@/modules/budgets/budget-history';
import { availableFor, resolveAvailable } from '@/modules/budgets/budget-rollover.util';
import { BudgetsService } from '@/modules/budgets/budgets.service';
import { LeftToSpendService } from '@/modules/budgets/left-to-spend.service';
import { workspaceCurrencyStub } from '../../../helpers/workspace-currency-stub';

// A three-decimal currency keeps its fils in the budget figures (#2124).

describe('resolveAvailable in a three-decimal currency', () => {
  const previous = [{ spent: 3.457, limit: 10 }];

  it('carries the fils of what was left', () => {
    expect(resolveAvailable(10, BudgetRolloverMode.CARRY, previous, 0, 'KWD')).toEqual({
      carriedAmount: 6.543,
      availableAmount: 16.543,
    });
  });

  it('still rounds to cents in a two- or zero-decimal currency', () => {
    for (const currency of ['EUR', 'JPY', undefined]) {
      expect(resolveAvailable(10, BudgetRolloverMode.CARRY, previous, 0, currency)).toEqual({
        carriedAmount: 6.54,
        availableAmount: 16.54,
      });
    }
  });
});

describe('Left to spend in a KWD workspace', () => {
  const categories = [{ id: 'groceries', parentId: null }];
  const groceries = {
    id: 'groceries',
    workspaceId: 'ws-kwd',
    name: 'Groceries',
    categoryId: 'groceries',
    periodType: BudgetPeriodType.MONTHLY,
    limitAmount: 100,
    currency: 'KWD',
    rolloverMode: BudgetRolloverMode.NONE,
    goalId: null,
    goal: null,
    startsOn: null,
    endsOn: null,
    createdAt: new Date(2026, 0, 1),
  };
  const spending = [
    { date: '2026-11-05', currency: 'KWD', categoryId: 'groceries', each: '12.346', count: '1' },
    { date: '2026-11-09', currency: 'KWD', categoryId: 'groceries', each: '3.457', count: '1' },
  ];
  const query = {
    select: vi.fn().mockReturnThis(),
    addSelect: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    groupBy: vi.fn().mockReturnThis(),
    addGroupBy: vi.fn().mockReturnThis(),
    getRawMany: vi.fn(async () => spending),
  };
  const budgetRepository = { find: vi.fn(async () => [groceries]) };
  const categoryRepository = { find: vi.fn(async () => categories) };
  const transactionRepository = { createQueryBuilder: vi.fn(() => query) };

  it('keeps the fils of what was spent and what is left', async () => {
    const currency = workspaceCurrencyStub('KWD');
    const budgets = new BudgetsService(
      budgetRepository as never,
      transactionRepository as never,
      {} as never,
      {} as never,
      {} as never,
      currency as never,
      categoryRepository as never,
      undefined,
      { getRateOrNull: vi.fn(async () => null) } as never,
    );
    const service = new LeftToSpendService(
      budgetRepository as never,
      categoryRepository as never,
      transactionRepository as never,
      budgets,
      currency as never,
      undefined as never,
    );

    const result = await service.forMonth('ws-kwd', '2026-11', new Date(2026, 10, 15));

    expect(result).toMatchObject({ currency: 'KWD', allowed: 100, spent: 15.803, left: 84.197 });
  });
});

describe('availableFor', () => {
  it('rounds a budget in its own currency', () => {
    const previous = [{ spent: 3.457, limit: 10 }];
    const budget = (currency: string) => ({ rolloverMode: BudgetRolloverMode.CARRY, currency });

    expect(availableFor(budget('KWD'), 10, previous).availableAmount).toBe(16.543);
    expect(availableFor(budget('EUR'), 10, previous).availableAmount).toBe(16.54);
  });
});

describe('a KWD budget', () => {
  const kwdBudget = (rolloverMode: BudgetRolloverMode) =>
    ({
      id: 'groceries',
      workspaceId: 'ws-kwd',
      categoryId: 'groceries',
      currency: 'KWD',
      limitAmount: 10,
      periodType: BudgetPeriodType.MONTHLY,
      rolloverMode,
      startsOn: null,
      endsOn: null,
      createdAt: new Date(2026, 0, 1),
    }) as never;

  it('keeps the fils of a past period and of what it carries', async () => {
    const builder = {
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      groupBy: vi.fn().mockReturnThis(),
      addGroupBy: vi.fn().mockReturnThis(),
      getRawMany: vi.fn(async () => [
        { date: '2026-03-10', currency: 'KWD', categoryId: 'groceries', each: '3.457', count: '1' },
        { date: '2026-04-02', currency: 'KWD', categoryId: 'groceries', each: '1.001', count: '1' },
      ]),
    };
    const march = { start: new Date(2026, 2, 1), end: new Date(2026, 2, 31) };
    const april = { start: new Date(2026, 3, 1), end: new Date(2026, 3, 30) };

    const figures = await measurePeriods(
      { transactions: { createQueryBuilder: vi.fn(() => builder) } as never },
      'ws-kwd',
      [{ budget: kwdBudget(BudgetRolloverMode.CARRY), family: ['groceries'], periods: [march, april] }],
    );

    expect(figures.get('groceries')?.map(f => [f.spent, f.available])).toEqual([
      [3.457, 10],
      [1.001, 16.543],
    ]);
  });

  it('shows what the current period spent and has in fils', async () => {
    const service = new BudgetsService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      workspaceCurrencyStub('KWD') as never,
      {} as never,
    ) as unknown as Record<string, (...args: unknown[]) => unknown>;
    const april = { start: new Date(2026, 3, 1), end: new Date(2026, 3, 30) };
    vi.spyOn(service, 'periodRange').mockResolvedValue(april);
    vi.spyOn(service, 'categoryIdsFor').mockResolvedValue(['groceries']);
    vi.spyOn(service, 'computeSpending').mockResolvedValue({ spent: 15.803, unconverted: [], missing: [] });
    vi.spyOn(service, 'previousPeriodsSpent').mockResolvedValue([{ spent: 3.457, limit: 10, missing: [] }]);

    const figures = await service.measure(kwdBudget(BudgetRolloverMode.CARRY), new Date(2026, 3, 15));

    expect(figures).toMatchObject({ spentAmount: 15.803, availableAmount: 16.543, carriedAmount: 6.543 });
  });
});
