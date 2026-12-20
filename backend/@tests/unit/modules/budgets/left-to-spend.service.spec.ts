import { BudgetPeriodType, BudgetRolloverMode } from '@/entities/budget.entity';
import { BudgetsService } from '@/modules/budgets/budgets.service';
import { LeftToSpendService } from '@/modules/budgets/left-to-spend.service';
import { workspaceCurrencyStub } from '../../../helpers/workspace-currency-stub';

/**
 * "Left to spend" over November 2026 (30 days; the 1st is a Sunday), with a
 * budget of every period and a parent and child both budgeted (#658).
 */
describe('LeftToSpendService', () => {
  // Food > Groceries; Insurance, Transport, Utilities and Fun stand alone.
  const categories = [
    { id: 'food', parentId: null },
    { id: 'groceries', parentId: 'food' },
    { id: 'insurance', parentId: null },
    { id: 'transport', parentId: null },
    { id: 'utilities', parentId: null },
    { id: 'fun', parentId: null },
  ];
  const budget = (
    id: string,
    categoryId: string,
    periodType: BudgetPeriodType,
    limitAmount: number,
    extra: Record<string, unknown> = {},
  ) => ({
    id,
    workspaceId: 'ws-1',
    name: id,
    categoryId,
    periodType,
    limitAmount,
    currency: 'USD',
    rolloverMode: BudgetRolloverMode.NONE,
    goalId: null,
    goal: null,
    startsOn: null,
    endsOn: null,
    createdAt: new Date(2026, 0, 1),
    ...extra,
  });
  const everyPeriod = () => [
    budget('food', 'food', BudgetPeriodType.MONTHLY, 800),
    // Part of Food's 800: its limit is not planned a second time.
    budget('groceries', 'groceries', BudgetPeriodType.MONTHLY, 500),
    // 3,650 a year is 10 a day: 300 for 30 days.
    budget('insurance', 'insurance', BudgetPeriodType.ANNUAL, 3650),
    // 70 a week is 10 a day: 1 day of the week of 26 Oct, four whole weeks, 1 day of the week of 30 Nov.
    budget('transport', 'transport', BudgetPeriodType.WEEKLY, 70),
    // 920 a quarter of 92 days is 10 a day.
    budget('utilities', 'utilities', BudgetPeriodType.QUARTERLY, 920),
  ];
  // Summed per day, currency and category, as the spending query answers.
  const spending = [
    { date: '2026-11-05', currency: 'USD', categoryId: 'groceries', each: '200', count: '1' },
    { date: '2026-11-07', currency: 'USD', categoryId: 'insurance', each: '100', count: '1' },
    { date: '2026-11-20', currency: 'USD', categoryId: 'transport', each: '50', count: '1' },
    { date: '2026-11-21', currency: 'USD', categoryId: 'fun', each: '999', count: '1' },
  ];

  const budgetRepository = { find: vi.fn() };
  const categoryRepository = { find: vi.fn(async () => categories) };
  const rows = vi.fn();
  const query = {
    select: vi.fn().mockReturnThis(),
    addSelect: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    groupBy: vi.fn().mockReturnThis(),
    addGroupBy: vi.fn().mockReturnThis(),
    getRawMany: rows,
  };
  const transactionRepository = { createQueryBuilder: vi.fn(() => query) };
  const exchangeRates = { getRateOrNull: vi.fn(async () => null) };
  const now = new Date(2026, 10, 15);

  const service = (payPeriods?: unknown) => {
    const budgets = new BudgetsService(
      budgetRepository as never,
      transactionRepository as never,
      {} as never,
      {} as never,
      {} as never,
      workspaceCurrencyStub() as never,
      categoryRepository as never,
      undefined,
      exchangeRates as never,
    );
    return new LeftToSpendService(
      budgetRepository as never,
      categoryRepository as never,
      transactionRepository as never,
      budgets,
      workspaceCurrencyStub() as never,
      payPeriods as never,
    );
  };

  beforeEach(() => {
    vi.clearAllMocks();
    // Only the categories asked for come back, as the query filters them.
    rows.mockImplementation(async () => {
      const [, params] = query.andWhere.mock.calls.find(([sql]) =>
        String(sql).includes('categoryIds'),
      ) ?? [undefined, { categoryIds: [] }];
      return spending.filter(row => params.categoryIds.includes(row.categoryId));
    });
  });

  it('counts every budget by its share of the month, and each row once', async () => {
    budgetRepository.find.mockResolvedValue(everyPeriod());

    const result = await service().forMonth('ws-1', '2026-11', now);

    // 800 (Food, Groceries inside it) + 300 + 300 + 300.
    // Spent: groceries 200 once (not again for Groceries), insurance 100, transport 50; Fun has no budget.
    expect(result).toEqual({
      month: '2026-11',
      currency: 'USD',
      budgeted: true,
      periodEnd: '2026-11-30',
      allowed: 1700,
      spent: 350,
      left: 1350,
      unconverted: [],
    });
  });

  it("names the pay period's last day, as the month starting on the 25th ends the 24th", async () => {
    budgetRepository.find.mockResolvedValue(everyPeriod());
    const payPeriods = { contextFor: async () => ({ monthStart: { kind: 'day', day: 25 } }) };

    const result = await service(payPeriods).forMonth('ws-1', '2026-11', now);

    expect(result.periodEnd).toBe('2026-11-24');
  });

  it("leaves out a budget of an archived goal, as Budget vs Actual does", async () => {
    budgetRepository.find.mockResolvedValue([
      ...everyPeriod(),
      // The goal was archived: the relation comes back empty.
      budget('moving', 'fun', BudgetPeriodType.MONTHLY, 1000, { goalId: 'goal-1', goal: null }),
    ]);

    const result = await service().forMonth('ws-1', '2026-11', now);

    expect(result.allowed).toBe(1700);
    // Fun's 999 is covered by no live budget.
    expect(result.spent).toBe(350);
  });

  it('gives a budget only the days of its own window', async () => {
    budgetRepository.find.mockResolvedValue([
      // From the 16th: 15 of 30 days of a monthly 600.
      budget('food', 'food', BudgetPeriodType.MONTHLY, 600, { startsOn: '2026-11-16' }),
    ]);

    const result = await service().forMonth('ws-1', '2026-11', now);

    expect(result.allowed).toBe(300);
    // The groceries row of the 5th is before the window.
    expect(result.spent).toBe(0);
  });

  it('plans one category once when it has a monthly and a weekly budget: the stricter', async () => {
    budgetRepository.find.mockResolvedValue([
      // 20 a day against 10 a day.
      budget('food-month', 'food', BudgetPeriodType.MONTHLY, 600),
      budget('food-week', 'food', BudgetPeriodType.WEEKLY, 70),
    ]);

    const result = await service().forMonth('ws-1', '2026-11', now);

    // Groceries' 200 is Food's, counted once.
    expect(result).toMatchObject({ allowed: 300, spent: 200, left: 100 });
  });

  it("leaves a subcategory's budget the days its parent's budget does not govern", async () => {
    budgetRepository.find.mockResolvedValue([
      // Food from the 16th: 15 days of 20.
      budget('food', 'food', BudgetPeriodType.MONTHLY, 600, { startsOn: '2026-11-16' }),
      // Groceries all month: its 1st to 15th, 15 days of 10.
      budget('groceries', 'groceries', BudgetPeriodType.MONTHLY, 300),
    ]);

    const result = await service().forMonth('ws-1', '2026-11', now);

    // The 200 on groceries of the 5th counts, as on the Budgets page.
    expect(result).toMatchObject({ allowed: 450, spent: 200, left: 250 });
  });

  it("counts the oldest of two goals' budgets on one category, whichever loads first", async () => {
    const older = budget('trip-a', 'fun', BudgetPeriodType.MONTHLY, 100, {
      goalId: 'a',
      goal: { id: 'a' },
      createdAt: new Date(2026, 0, 1),
    });
    const newer = budget('trip-b', 'fun', BudgetPeriodType.MONTHLY, 60, {
      goalId: 'b',
      goal: { id: 'b' },
      createdAt: new Date(2026, 1, 1),
    });
    budgetRepository.find.mockResolvedValue([newer, older]);
    const first = await service().forMonth('ws-1', '2026-11', now);
    budgetRepository.find.mockResolvedValue([older, newer]);
    const second = await service().forMonth('ws-1', '2026-11', now);

    expect([first.allowed, second.allowed]).toEqual([100, 100]);
  });

  it("gives a rollover budget the month's money after the carry, measured in one query", async () => {
    budgetRepository.find.mockResolvedValue([
      budget('food', 'food', BudgetPeriodType.MONTHLY, 100, {
        rolloverMode: BudgetRolloverMode.CARRY,
        createdAt: new Date(2026, 9, 1),
      }),
    ]);
    // The history since October (150 spent of 100), then November's rows.
    rows
      .mockResolvedValueOnce([
        { date: '2026-10-12', currency: 'USD', categoryId: 'groceries', each: '150', count: '1' },
        { date: '2026-11-05', currency: 'USD', categoryId: 'groceries', each: '20', count: '1' },
      ])
      .mockResolvedValueOnce([{ date: '2026-11-05', currency: 'USD', categoryId: 'groceries', each: '20', count: '1' }]);

    const result = await service().forMonth('ws-1', '2026-11', now);

    // 100 less October's 50 overspent.
    expect(result).toMatchObject({ allowed: 50, spent: 20, left: 30 });
    expect(transactionRepository.createQueryBuilder).toHaveBeenCalledTimes(2);
  });

  // Risk probe P9: the leftover carried into November counts whole, not by the
  // share of the week that spans 1 November; the weeks' own limits count by
  // their days in the month. The weekday the month starts on changes nothing.
  it("counts a weekly rollover budget's unspent carry in full, plus the weeks' share of the month", async () => {
    budgetRepository.find.mockResolvedValue([
      // From Thursday 1 October, nothing spent: 4 weeks' 280 carried into the week of 26 October.
      budget('transport', 'transport', BudgetPeriodType.WEEKLY, 70, {
        rolloverMode: BudgetRolloverMode.CARRY,
        startsOn: '2026-10-01',
      }),
    ]);
    rows.mockResolvedValue([]);

    const result = await service().forMonth('ws-1', '2026-11', now);

    // 280 carried + 1 November (10) + four whole weeks (280) + 30 November (10).
    expect(result.allowed).toBe(280 + 10 + 280 + 10);
  });

  it('gives the same rule to a month that starts on a Monday', async () => {
    budgetRepository.find.mockResolvedValue([
      // From Friday 1 May, nothing spent: five weeks' 350 carried into Monday 1 June.
      budget('transport', 'transport', BudgetPeriodType.WEEKLY, 70, {
        rolloverMode: BudgetRolloverMode.CARRY,
        startsOn: '2026-05-01',
      }),
    ]);
    rows.mockResolvedValue([]);

    const result = await service().forMonth('ws-1', '2026-06', new Date(2026, 5, 15));

    // 350 carried + four whole weeks (280) + 29–30 June of the last week (20).
    expect(result.allowed).toBe(350 + 280 + 20);
  });

  it('names a currency it has no rate for instead of counting it one to one', async () => {
    budgetRepository.find.mockResolvedValue([
      budget('food', 'food', BudgetPeriodType.MONTHLY, 800),
      budget('insurance', 'insurance', BudgetPeriodType.ANNUAL, 3650, { currency: 'EUR' }),
    ]);

    const result = await service().forMonth('ws-1', '2026-11', now);

    // Two currencies: the workspace's. EUR has no rate to it here.
    // With a currency left out, the three figures are unknown, not smaller.
    expect(result).toMatchObject({
      currency: 'USD',
      allowed: null,
      spent: null,
      left: null,
      unconverted: ['EUR'],
    });
  });

  it('says when no budget governs the month', async () => {
    budgetRepository.find.mockResolvedValue([
      budget('food', 'food', BudgetPeriodType.MONTHLY, 800, { endsOn: '2026-10-31' }),
    ]);

    const result = await service().forMonth('ws-1', '2026-11', now);

    expect(result).toMatchObject({ budgeted: false, allowed: 0, spent: 0, left: 0 });
  });
});
