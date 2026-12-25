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
      undefined,
      undefined,
      undefined,
      payPeriods as never,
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
      // From the 16th: the whole 600, for its 15 days.
      budget('food', 'food', BudgetPeriodType.MONTHLY, 600, { startsOn: '2026-11-16' }),
    ]);

    const result = await service().forMonth('ws-1', '2026-11', now);

    expect(result.allowed).toBe(600);
    // The groceries row of the 5th is before the window.
    expect(result.spent).toBe(0);
  });

  // A budget gives its whole limit to the days it governs in its own period, as its card does.
  describe('a budget that governs only part of its period', () => {
    const from = '2026-11-20';
    const allowedOf = async (budgets: unknown[], month = '2026-11', payPeriods?: unknown) => {
      budgetRepository.find.mockResolvedValue(budgets);
      return (await service(payPeriods).forMonth('ws-1', month, now)).allowed;
    };

    it.each([
      ['starts mid-month', { startsOn: from }],
      ['ends mid-month', { endsOn: '2026-11-10' }],
      ['starts and ends inside the month', { startsOn: '2026-11-08', endsOn: '2026-11-14' }],
      ['starts on the last day', { startsOn: '2026-11-30' }],
      ['has no window, though it was created mid-month', { createdAt: new Date(2026, 10, 20) }],
    ])('gives its whole limit when it %s', async (_name, window) => {
      expect(
        await allowedOf([budget('fun', 'fun', BudgetPeriodType.MONTHLY, 1000.01, window)]),
      ).toBe(1000.01);
    });

    it('takes from it only what was spent since it started, below zero when overspent', async () => {
      budgetRepository.find.mockResolvedValue([
        // Fun's 999 is of the 21st.
        budget('fun', 'fun', BudgetPeriodType.MONTHLY, 600, { startsOn: from }),
      ]);

      const result = await service().forMonth('ws-1', '2026-11', now);

      expect(result).toMatchObject({ allowed: 600, spent: 999, left: -399 });
    });

    it('gives nothing to the month before it starts, and its limit once to each month after', async () => {
      const started = [budget('fun', 'fun', BudgetPeriodType.MONTHLY, 600, { startsOn: from })];

      expect(await allowedOf(started, '2026-10')).toBe(0);
      expect(await allowedOf(started, '2026-12')).toBe(600);
    });

    it("follows the workspace's month: from the 20th, inside 25 October to 24 November", async () => {
      const payPeriods = { contextFor: async () => ({ monthStart: { kind: 'day', day: 25 } }) };
      const started = [budget('fun', 'fun', BudgetPeriodType.MONTHLY, 600, { startsOn: from })];

      expect(await allowedOf(started, '2026-11', payPeriods)).toBe(600);
    });

    it('gives a weekly budget its first, shorter week whole', async () => {
      // Friday the 20th: 70 for three days, 70 for the next week, 10 for Monday the 30th.
      expect(
        await allowedOf([budget('t', 'transport', BudgetPeriodType.WEEKLY, 70, { startsOn: from })]),
      ).toBe(150);
    });

    it("spreads a yearly budget's limit over the days left of its year, not into one month", async () => {
      // 5,100 from 20 November: 42 days left of the year in 2026, 11 of them in November.
      const yearly = budget('i', 'insurance', BudgetPeriodType.ANNUAL, 5100, { startsOn: from });

      expect(await allowedOf([yearly])).toBe(1335.71);
      expect(await allowedOf([yearly], '2026-12')).toBe(3764.29);
      // The next year is a whole one: 31 of 365 days.
      expect(await allowedOf([yearly], '2027-01')).toBe(433.15);
    });

    it('adds up a monthly budget and the weekly one that takes over from it', async () => {
      expect(
        await allowedOf([
          budget('month', 'fun', BudgetPeriodType.MONTHLY, 300, { endsOn: '2026-11-15' }),
          // Monday the 16th: two whole weeks and Monday the 30th.
          budget('week', 'fun', BudgetPeriodType.WEEKLY, 70, { startsOn: '2026-11-16' }),
        ]),
      ).toBe(300 + 70 + 70 + 10);
    });

    it('counts the new limit after it was changed inside the period, the old one before', async () => {
      const changed = [
        budget('fun', 'fun', BudgetPeriodType.MONTHLY, 600, {
          startsOn: '2026-10-20',
          limitHistory: [{ until: '2026-11-22', amount: 400 }],
        }),
      ];

      expect(await allowedOf(changed)).toBe(600);
      expect(await allowedOf(changed, '2026-10')).toBe(400);
    });

    it("carries a first, shorter month's whole leftover into the next", async () => {
      const carry = budget('fun', 'fun', BudgetPeriodType.MONTHLY, 100, {
        rolloverMode: BudgetRolloverMode.CARRY,
        startsOn: '2026-10-20',
      });
      const october = [
        { date: '2026-10-25', currency: 'USD', categoryId: 'fun', each: '30', count: '1' },
      ];
      rows.mockResolvedValue(october);
      expect(await allowedOf([carry], '2026-10')).toBe(100);
      // 100 and October's 70.
      expect(await allowedOf([carry])).toBe(170);
    });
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
      // Food from the 16th: its whole 600.
      budget('food', 'food', BudgetPeriodType.MONTHLY, 600, { startsOn: '2026-11-16' }),
      // Groceries all month: its 1st to 15th, 15 days of 10.
      budget('groceries', 'groceries', BudgetPeriodType.MONTHLY, 300),
    ]);

    const result = await service().forMonth('ws-1', '2026-11', now);

    // The 200 on groceries of the 5th counts, as on the Budgets page.
    expect(result).toMatchObject({ allowed: 750, spent: 200, left: 550 });
  });

  it("counts a goal's budget on the days no standalone budget on its category governs", async () => {
    const goal = { goalId: 'trip', goal: { id: 'trip' } };
    budgetRepository.find.mockResolvedValue([
      budget('fun-own', 'fun', BudgetPeriodType.MONTHLY, 300, { endsOn: '2026-11-15' }),
      budget('fun-trip', 'fun', BudgetPeriodType.MONTHLY, 200, { startsOn: '2026-11-16', ...goal }),
    ]);
    const after = await service().forMonth('ws-1', '2026-11', now);
    // Fun's 999 of the 21st is the goal's.
    expect(after).toMatchObject({ allowed: 500, spent: 999 });

    budgetRepository.find.mockResolvedValue([
      // 15 a day for the 1st to the 20th, where it wins over the goal's 10 a day.
      budget('fun-own', 'fun', BudgetPeriodType.MONTHLY, 300, { endsOn: '2026-11-20' }),
      budget('fun-trip', 'fun', BudgetPeriodType.MONTHLY, 300, goal),
    ]);
    const overlap = await service().forMonth('ws-1', '2026-11', now);
    expect(overlap.allowed).toBe(300 + 10 * 10);
  });

  it("counts two goals' budgets on one category each on its own days, the older where both govern", async () => {
    const goal = (id: string, created: Date) => ({ goalId: id, goal: { id }, createdAt: created });
    budgetRepository.find.mockResolvedValue([
      budget('trip-b', 'fun', BudgetPeriodType.MONTHLY, 200, {
        startsOn: '2026-11-16',
        ...goal('b', new Date(2026, 1, 1)),
      }),
      budget('trip-a', 'fun', BudgetPeriodType.MONTHLY, 300, {
        endsOn: '2026-11-15',
        ...goal('a', new Date(2026, 0, 1)),
      }),
    ]);
    // Fun's 999 of the 21st is the newer goal's.
    expect(await service().forMonth('ws-1', '2026-11', now)).toMatchObject({ allowed: 500, spent: 999 });

    budgetRepository.find.mockResolvedValue([
      // The older at 15 a day for the 1st to the 20th, over the newer's 10 a day.
      budget('trip-a', 'fun', BudgetPeriodType.MONTHLY, 300, {
        endsOn: '2026-11-20',
        ...goal('a', new Date(2026, 0, 1)),
      }),
      budget('trip-b', 'fun', BudgetPeriodType.MONTHLY, 300, goal('b', new Date(2026, 1, 1))),
    ]);
    expect((await service().forMonth('ws-1', '2026-11', now)).allowed).toBe(300 + 10 * 10);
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

  it('carries nothing into a budget created early on the 1st in a zone ahead of UTC (#2038)', async () => {
    // 01:00 on 1 November in Tokyo is still 31 October in UTC: October was never the budget's.
    budgetRepository.find.mockResolvedValue([
      budget('food', 'food', BudgetPeriodType.MONTHLY, 100, {
        workspaceId: 'ws-tokyo',
        rolloverMode: BudgetRolloverMode.CARRY,
        createdAt: new Date('2026-10-31T16:00:00.000Z'),
      }),
    ]);
    rows.mockResolvedValue([]);
    Object.assign(budgetRepository, {
      manager: {
        getRepository: () => ({
          findOne: vi.fn(async () => ({ id: 'ws-tokyo', settings: { timeZone: 'Asia/Tokyo' } })),
        }),
      },
    });

    try {
      const result = await service().forMonth('ws-tokyo', '2026-11', now);

      expect(result.allowed).toBe(100);
    } finally {
      Reflect.deleteProperty(budgetRepository, 'manager');
    }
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

  it("gives a rollover budget that ends inside the month what its card shows, a cover or a later limit included", async () => {
    const carry = { rolloverMode: BudgetRolloverMode.CARRY, startsOn: '2026-10-20', endsOn: '2026-11-10' };
    budgetRepository.find.mockResolvedValue([
      // October's 100 unspent, carried; November's 100 and 50 covered from another budget.
      budget('covered', 'utilities', BudgetPeriodType.MONTHLY, 100, {
        ...carry,
        periodMoves: [{ id: 'm1', end: '2026-11-30', amount: 50, peerId: 'other' }],
      }),
    ]);
    expect((await service().forMonth('ws-1', '2026-11', now)).allowed).toBe(100 + 150);

    budgetRepository.find.mockResolvedValue([
      // October at 400, carried; November at 600, the limit since the 20th.
      budget('changed', 'utilities', BudgetPeriodType.MONTHLY, 600, {
        ...carry,
        limitHistory: [{ until: '2026-11-20', amount: 400 }],
      }),
    ]);
    expect((await service().forMonth('ws-1', '2026-11', now)).allowed).toBe(400 + 600);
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

  it('walks only the days of a far-away month', async () => {
    budgetRepository.find.mockResolvedValue([budget('t', 'transport', BudgetPeriodType.WEEKLY, 70)]);

    expect((await service().forMonth('ws-1', '9999-11', now)).allowed).toBe(300);
    // The month after has no last day the month rule can name (year 10000): no day is walked.
    expect((await service().forMonth('ws-1', '9999-12', now)).allowed).toBe(0);
  });

  it('says when no budget governs the month', async () => {
    budgetRepository.find.mockResolvedValue([
      budget('food', 'food', BudgetPeriodType.MONTHLY, 800, { endsOn: '2026-10-31' }),
    ]);

    const result = await service().forMonth('ws-1', '2026-11', now);

    expect(result).toMatchObject({ budgeted: false, allowed: 0, spent: 0, left: 0 });
  });
});
