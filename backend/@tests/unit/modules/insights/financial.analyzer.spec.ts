import { flowsSql } from '@/common/utils/counted-transactions.util';
import { BudgetPeriodType } from '@/entities/budget.entity';
import { InsightSeverity, InsightType } from '@/entities/insight.entity';
import { FinancialAnalyzer } from '@/modules/insights/analyzers/financial.analyzer';
import { monthBounds } from '@/modules/insights/analyzers/month-bounds';
import { renderInsight } from '@/modules/insights/insight-translations';
import { localMidnight } from '@/modules/pay-period/pay-period-dates';

const CONTEXT = { userId: 'user-1', workspaceId: 'workspace-1' };

/** `date_trunc('month', ...)` output for the month `monthsAgo` before now. */
function monthStart(monthsAgo: number): string {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() - monthsAgo, 1).toISOString();
}

function categoryRow(
  categoryId: string,
  categoryName: string,
  monthsAgo: number,
  total: number,
  currency = 'USD',
) {
  return { categoryId, categoryName, month: monthStart(monthsAgo), currency, total: String(total) };
}

/**
 * The analyzer runs one grouped category query and two monthly-total queries.
 * `categoryRows` answers the first, `monthlyTotals` answers the rest in the
 * order the analyzer asks for them (current month, then previous).
 */
function createTransactionRepository(options: {
  categoryRows?: ReturnType<typeof categoryRow>[];
  monthlyTotals?: Array<{ income: string; spent: string; currency?: string }>;
}) {
  const monthlyTotals = [...(options.monthlyTotals ?? [])];

  // One builder per query: the category query joins the category, the monthly
  // ones do not; both answer per currency.
  const builders: any[] = [];
  const createQueryBuilder = vi.fn(() => {
    let joinsCategory = false;
    const builder: any = {
      innerJoin: vi.fn(() => {
        joinsCategory = true;
        return builder;
      }),
      select: vi.fn(() => builder),
      addSelect: vi.fn(() => builder),
      where: vi.fn(() => builder),
      andWhere: vi.fn(() => builder),
      groupBy: vi.fn(() => builder),
      addGroupBy: vi.fn(() => builder),
      setParameters: vi.fn(() => builder),
      getRawMany: vi.fn(async () =>
        joinsCategory
          ? (options.categoryRows ?? [])
          : [{ currency: 'USD', ...(monthlyTotals.shift() ?? { income: '0', spent: '0' }) }],
      ),
    };
    builders.push(builder);
    return builder;
  });

  return { createQueryBuilder, builders } as any;
}

/** UAH converts at 0.024 to the workspace's USD; XYZ has no rate at all. */
function createRates() {
  return {
    getRateOrNull: vi.fn(async (from: string) => (from === 'UAH' ? 0.024 : null)),
  } as any;
}

function createWorkspaceRepository() {
  return { findOne: vi.fn(async () => ({ id: 'workspace-1', currency: 'USD' })) } as any;
}

function createBudgetRepository(
  categoryIds: string[],
  windows: Record<string, { startsOn?: string; endsOn?: string }> = {},
) {
  return {
    find: vi.fn(async () =>
      categoryIds.map(categoryId => ({
        categoryId,
        periodType: BudgetPeriodType.MONTHLY,
        ...windows[categoryId],
      })),
    ),
  } as any;
}

/** The category tree: each category with the one above it. */
function createCategoryRepository(parents: Record<string, string | null>) {
  return {
    find: vi.fn(async () => Object.entries(parents).map(([id, parentId]) => ({ id, parentId }))),
  } as any;
}

/** The analyzer only reads riskyPercent, the totals shown alongside it and the lines that split it. */
function createNetWorthService(riskyPercent = 0) {
  return {
    getNetWorth: vi.fn(async () => ({ riskyPercent, assetsTotal: 1000, assetLines: [], groups: [] })),
  } as any;
}

describe('FinancialAnalyzer', () => {
  it('returns nothing without a workspace to aggregate over', async () => {
    const analyzer = new FinancialAnalyzer(
      createTransactionRepository({}),
      createBudgetRepository([]),
      createNetWorthService(),
      createRates(),
      createWorkspaceRepository(),
    );

    const results = await analyzer.analyze({ userId: 'user-1', workspaceId: null });

    expect(results).toEqual([]);
  });

  it('flags the category furthest above its own trailing average', async () => {
    const analyzer = new FinancialAnalyzer(
      createTransactionRepository({
        categoryRows: [
          // 300 now vs an average of 100 — a 200% jump.
          categoryRow('cat-1', 'Такси', 0, 300),
          categoryRow('cat-1', 'Такси', 1, 100),
          categoryRow('cat-1', 'Такси', 2, 100),
          categoryRow('cat-1', 'Такси', 3, 100),
          // 130 now vs an average of 100 — a smaller 30% jump.
          categoryRow('cat-2', 'Кафе', 0, 130),
          categoryRow('cat-2', 'Кафе', 1, 100),
          categoryRow('cat-2', 'Кафе', 2, 100),
          categoryRow('cat-2', 'Кафе', 3, 100),
        ],
      }),
      createBudgetRepository(['cat-1', 'cat-2']),
      createNetWorthService(),
      createRates(),
      createWorkspaceRepository(),
    );

    const results = await analyzer.analyze(CONTEXT);
    const rising = results.find(item => item.type === InsightType.SPENDING_TREND_UP);

    expect(rising).toBeDefined();
    expect(rising).toMatchObject({
      messageKey: 'trend.category_rising',
      messageParams: { category: 'Такси', percent: 200 },
      severity: InsightSeverity.WARN,
    });
    // The link opens the leaderboard on this month, so the row it rings shows
    // the total the advice quoted rather than an all-time one.
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    expect(rising?.data).toMatchObject({ month, categoryName: 'Такси' });
  });

  it("buckets the categories by the workspace's month when it starts on another day", async () => {
    // 9 November under day 15: the running month is "October", 15 Oct – 14 Nov.
    vi.useFakeTimers({ now: new Date(2026, 10, 9, 12), toFake: ['Date'] });
    try {
      const row = (day: string, total: number) => ({
        categoryId: 'cat-1',
        categoryName: 'Taxi',
        month: day,
        currency: 'USD',
        total: String(total),
      });
      const payPeriods = {
        contextFor: vi.fn(async () => ({
          monthStart: { kind: 'day', day: 15 },
          salary: null,
          holidays: [],
          holidayCountry: null,
        })),
      } as any;
      const analyzer = new FinancialAnalyzer(
        createTransactionRepository({
          categoryRows: [
            // 300 in the running month (200 of it on 20 October), 100 in each before.
            row('2026-10-20', 200),
            row('2026-11-05', 100),
            row('2026-09-20', 100),
            row('2026-08-20', 100),
            row('2026-07-20', 100),
          ],
        }),
        createBudgetRepository(['cat-1']),
        createNetWorthService(),
        createRates(),
        createWorkspaceRepository(),
        payPeriods,
      );

      const results = await analyzer.analyze(CONTEXT);
      const rising = results.find(item => item.type === InsightType.SPENDING_TREND_UP);

      // By calendar month it would be 100 in November against 133 before: no rise.
      expect(rising?.messageParams).toMatchObject({ category: 'Taxi', percent: 200 });
      expect(rising?.data).toMatchObject({ month: '2026-10' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('reads 500 UAH at its rate, not as 500 of the workspace currency', async () => {
    const analyzer = new FinancialAnalyzer(
      createTransactionRepository({
        categoryRows: [
          // 500 UAH = 12 USD now, against 100 USD a month before: no rise at all.
          categoryRow('cat-1', 'Donate', 0, 500, 'UAH'),
          categoryRow('cat-1', 'Donate', 1, 100),
          categoryRow('cat-1', 'Donate', 2, 100),
          categoryRow('cat-1', 'Donate', 3, 100),
          // 400 USD + 1000 UAH (24 USD) now: one category, both currencies, 424 vs 100.
          categoryRow('cat-2', 'Travel', 0, 400),
          categoryRow('cat-2', 'Travel', 0, 1000, 'UAH'),
          categoryRow('cat-2', 'Travel', 1, 100),
          categoryRow('cat-2', 'Travel', 2, 100),
          categoryRow('cat-2', 'Travel', 3, 100),
          // No rate for XYZ: left out, not counted as 900 USD.
          categoryRow('cat-3', 'Gifts', 0, 900, 'XYZ'),
          categoryRow('cat-3', 'Gifts', 1, 100),
          categoryRow('cat-3', 'Gifts', 2, 100),
          categoryRow('cat-3', 'Gifts', 3, 100),
        ],
      }),
      createBudgetRepository(['cat-1', 'cat-2', 'cat-3']),
      createNetWorthService(),
      createRates(),
      createWorkspaceRepository(),
    );

    const results = await analyzer.analyze(CONTEXT);
    const rising = results.filter(item => item.type === InsightType.SPENDING_TREND_UP);

    expect(rising).toHaveLength(1);
    expect(rising[0].messageParams).toMatchObject({ category: 'Travel', percent: 324 });
  });

  it('ignores a category whose spending is below the rising threshold', async () => {
    const analyzer = new FinancialAnalyzer(
      createTransactionRepository({
        categoryRows: [
          categoryRow('cat-2', 'Кафе', 0, 110),
          categoryRow('cat-2', 'Кафе', 1, 100),
          categoryRow('cat-2', 'Кафе', 2, 100),
          categoryRow('cat-2', 'Кафе', 3, 100),
        ],
      }),
      createBudgetRepository(['cat-2']),
      createNetWorthService(),
      createRates(),
      createWorkspaceRepository(),
    );

    const results = await analyzer.analyze(CONTEXT);

    expect(results.some(item => item.type === InsightType.SPENDING_TREND_UP)).toBe(false);
  });

  it('ignores a big percent rise that is small in money', async () => {
    const analyzer = new FinancialAnalyzer(
      createTransactionRepository({
        categoryRows: [
          // The real case: 6.61 now against an average of 2.88 is +129%, but 3.73 USD.
          categoryRow('cat-ads', 'Advertising', 0, 6.61),
          categoryRow('cat-ads', 'Advertising', 1, 2.88),
          categoryRow('cat-ads', 'Advertising', 2, 2.88),
          categoryRow('cat-ads', 'Advertising', 3, 2.88),
        ],
      }),
      createBudgetRepository(['cat-ads']),
      createNetWorthService(),
      createRates(),
      createWorkspaceRepository(),
    );

    const results = await analyzer.analyze(CONTEXT);

    expect(results.some(item => item.type === InsightType.SPENDING_TREND_UP)).toBe(false);
  });

  it('sets the money floor in the workspace currency', async () => {
    // 1 USD = 500 KZT, so the floor is 25 000 KZT.
    const rates = { getRateOrNull: vi.fn(async (from: string) => (from === 'USD' ? 500 : null)) };
    const workspaces = { findOne: vi.fn(async () => ({ id: 'workspace-1', currency: 'KZT' })) };
    const analyzer = new FinancialAnalyzer(
      createTransactionRepository({
        categoryRows: [
          // +20 000 KZT (+100%): about 40 USD, under the floor.
          categoryRow('cat-1', 'Кафе', 0, 40_000, 'KZT'),
          categoryRow('cat-1', 'Кафе', 1, 20_000, 'KZT'),
          categoryRow('cat-1', 'Кафе', 2, 20_000, 'KZT'),
          categoryRow('cat-1', 'Кафе', 3, 20_000, 'KZT'),
          // +30 000 KZT (+50%): about 60 USD, over it.
          categoryRow('cat-2', 'Такси', 0, 90_000, 'KZT'),
          categoryRow('cat-2', 'Такси', 1, 60_000, 'KZT'),
          categoryRow('cat-2', 'Такси', 2, 60_000, 'KZT'),
          categoryRow('cat-2', 'Такси', 3, 60_000, 'KZT'),
        ],
      }),
      createBudgetRepository(['cat-1', 'cat-2']),
      createNetWorthService(),
      rates as any,
      workspaces as any,
    );

    const results = await analyzer.analyze(CONTEXT);
    const rising = results.filter(item => item.type === InsightType.SPENDING_TREND_UP);

    expect(rising).toHaveLength(1);
    expect(rising[0].messageParams).toMatchObject({ category: 'Такси', percent: 50 });
  });

  it('reports no rise while the money floor has no rate, not a floor taken 1:1', async () => {
    const analyzer = new FinancialAnalyzer(
      createTransactionRepository({
        categoryRows: [
          // +100 KZT: over a floor of "50" read as tenge, under a floor of 50 USD at any rate.
          categoryRow('cat-1', 'Cafe', 0, 200, 'KZT'),
          categoryRow('cat-1', 'Cafe', 1, 100, 'KZT'),
          categoryRow('cat-1', 'Cafe', 2, 100, 'KZT'),
          categoryRow('cat-1', 'Cafe', 3, 100, 'KZT'),
        ],
      }),
      createBudgetRepository(['cat-1']),
      createNetWorthService(),
      { getRateOrNull: vi.fn(async () => null) } as any,
      { findOne: vi.fn(async () => ({ id: 'workspace-1', currency: 'KZT' })) } as any,
    );

    const results = await analyzer.analyze(CONTEXT);

    expect(results.some(item => item.type === InsightType.SPENDING_TREND_UP)).toBe(false);
  });

  it('ignores a category with no history instead of reporting an infinite jump', async () => {
    const analyzer = new FinancialAnalyzer(
      createTransactionRepository({
        categoryRows: [categoryRow('cat-new', 'Ремонт', 0, 5000)],
      }),
      createBudgetRepository(['cat-new']),
      createNetWorthService(),
      createRates(),
      createWorkspaceRepository(),
    );

    const results = await analyzer.analyze(CONTEXT);

    expect(results.some(item => item.type === InsightType.SPENDING_TREND_UP)).toBe(false);
  });

  it('averages over the months the workspace has data for, not over months before its first row (#2020)', async () => {
    // Data starts on the 1st of last month: the same 300 a month is no rise.
    const analyzer = new FinancialAnalyzer(
      createTransactionRepository({
        categoryRows: [
          categoryRow('cat-1', 'ACME Groceries', 0, 300),
          categoryRow('cat-1', 'ACME Groceries', 1, 300),
        ],
      }),
      createBudgetRepository(['cat-1']),
      createNetWorthService(),
      createRates(),
      createWorkspaceRepository(),
    );

    const results = await analyzer.analyze(CONTEXT);

    expect(results.some(item => item.type === InsightType.SPENDING_TREND_UP)).toBe(false);
  });

  it('still flags a rise against the one month the workspace has data for (#2020)', async () => {
    const analyzer = new FinancialAnalyzer(
      createTransactionRepository({
        categoryRows: [
          categoryRow('cat-1', 'ACME Groceries', 0, 300),
          categoryRow('cat-1', 'ACME Groceries', 1, 100),
        ],
      }),
      createBudgetRepository(['cat-1']),
      createNetWorthService(),
      createRates(),
      createWorkspaceRepository(),
    );

    const results = await analyzer.analyze(CONTEXT);
    const rising = results.find(item => item.type === InsightType.SPENDING_TREND_UP);

    expect(rising).toMatchObject({ messageParams: { category: 'ACME Groceries', percent: 200 } });
    expect(rising?.data).toMatchObject({ current: 300, average: 100 });
  });

  it('does not take a month the data begins halfway through as a baseline (#2020)', async () => {
    const now = new Date();
    const midLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 15).toISOString();
    const analyzer = new FinancialAnalyzer(
      createTransactionRepository({
        categoryRows: [
          categoryRow('cat-1', 'ACME Groceries', 0, 300),
          { ...categoryRow('cat-1', 'ACME Groceries', 1, 150), month: midLastMonth },
        ],
      }),
      createBudgetRepository(['cat-1']),
      createNetWorthService(),
      createRates(),
      createWorkspaceRepository(),
    );

    const results = await analyzer.analyze(CONTEXT);

    expect(results.some(item => item.type === InsightType.SPENDING_TREND_UP)).toBe(false);
  });

  it('reads one month before the oldest trailing month, to tell whether the data begins in it (#2020)', async () => {
    const today = '2026-12-22';
    const transactions = createTransactionRepository({});
    const analyzer = new FinancialAnalyzer(
      transactions,
      createBudgetRepository([]),
      createNetWorthService(),
      createRates(),
      createWorkspaceRepository(),
    );

    await analyzer.analyze({ ...CONTEXT, today });

    // Three trailing months plus the one before them: August for December.
    const categoryQuery = transactions.builders.find((builder: any) => builder.innerJoin.mock.calls.length > 0);
    expect(categoryQuery.andWhere).toHaveBeenCalledWith('t.transaction_date >= :start', {
      start: monthBounds(localMidnight(today), 4).start,
    });
  });

  it('names the largest current-month category that no budget covers', async () => {
    const analyzer = new FinancialAnalyzer(
      createTransactionRepository({
        categoryRows: [
          categoryRow('cat-1', 'Аренда', 0, 900),
          categoryRow('cat-2', 'Кафе', 0, 400),
          categoryRow('cat-3', 'Такси', 0, 200),
        ],
      }),
      createBudgetRepository(['cat-1']),
      createNetWorthService(),
      createRates(),
      createWorkspaceRepository(),
    );

    const results = await analyzer.analyze(CONTEXT);
    const unbudgeted = results.find(item => item.type === InsightType.CATEGORY_DOMINANCE);

    expect(unbudgeted).toMatchObject({
      messageKey: 'pattern.unbudgeted_top_category',
      messageParams: { category: 'Кафе' },
    });
  });

  it('says the category is the largest without a budget, not the largest expense', () => {
    const text = renderInsight('en', 'pattern.unbudgeted_top_category', { category: 'Dining Out' });

    expect(text.title).toBe('Your largest expense without a budget');
    expect(text.message).toMatch(/^"Dining Out" is your largest expense without a budget this month\./);
  });

  it('counts a subcategory under a budgeted parent as budgeted, as the Budgets page does', async () => {
    // Groceries sits under Food, which has a budget; Taxi has none.
    const analyzer = new FinancialAnalyzer(
      createTransactionRepository({
        categoryRows: [categoryRow('groceries', 'Groceries', 0, 900), categoryRow('taxi', 'Taxi', 0, 200)],
      }),
      createBudgetRepository(['food']),
      createNetWorthService(),
      createRates(),
      createWorkspaceRepository(),
      undefined,
      createCategoryRepository({ food: null, groceries: 'food', taxi: null }),
    );

    const results = await analyzer.analyze(CONTEXT);
    const unbudgeted = results.find(item => item.type === InsightType.CATEGORY_DOMINANCE);

    expect(unbudgeted?.messageParams).toEqual({ category: 'Taxi' });
  });

  it('does not count a budget that ended before this month', async () => {
    const analyzer = new FinancialAnalyzer(
      createTransactionRepository({
        categoryRows: [categoryRow('rent', 'Rent', 0, 900), categoryRow('taxi', 'Taxi', 0, 200)],
      }),
      createBudgetRepository(['rent'], { rent: { startsOn: '2020-01-01', endsOn: '2020-06-30' } }),
      createNetWorthService(),
      createRates(),
      createWorkspaceRepository(),
    );

    const results = await analyzer.analyze(CONTEXT);
    const unbudgeted = results.find(item => item.type === InsightType.CATEGORY_DOMINANCE);

    expect(unbudgeted?.messageParams).toEqual({ category: 'Rent' });
  });

  describe('on 22 December', () => {
    const day = (categoryId: string, categoryName: string, date: string, total: number) => ({
      categoryId,
      categoryName,
      month: date,
      currency: 'USD',
      total: String(total),
    });
    const RENT_AND_TAXI = [day('rent', 'Rent', '2026-12-05', 900), day('taxi', 'Taxi', '2026-12-21', 200)];
    const named = async (
      windows: { startsOn?: string; endsOn?: string } | null,
      rows = RENT_AND_TAXI,
      payPeriods?: unknown,
    ) => {
      const analyzer = new FinancialAnalyzer(
        createTransactionRepository({ categoryRows: rows }),
        createBudgetRepository(windows ? ['rent'] : [], windows ? { rent: windows } : {}),
        createNetWorthService(),
        createRates(),
        createWorkspaceRepository(),
        payPeriods as any,
      );
      // A refresh is given the workspace's day, as analysisContext reads it.
      const results = await analyzer.analyze({ ...CONTEXT, today: '2026-12-22' });
      return results.find(item => item.type === InsightType.CATEGORY_DOMINANCE)?.messageParams?.category;
    };

    beforeEach(() => {
      vi.useFakeTimers({ now: new Date(2026, 11, 22, 12), toFake: ['Date'] });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('does not count a budget that ended earlier this month: the Budgets page shows it inactive', async () => {
      expect(await named({ endsOn: '2026-12-03' })).toBe('Rent');
    });

    it('does not count a budget that starts later this month', async () => {
      expect(await named({ startsOn: '2026-12-28' })).toBe('Rent');
    });

    it('counts a budget on its last day', async () => {
      expect(await named({ endsOn: '2026-12-22' })).toBe('Taxi');
    });

    it("ranks the workspace's month: one that starts on the 20th leaves 5 December in the month before", async () => {
      const payPeriods = {
        contextFor: vi.fn(async () => ({
          monthStart: { kind: 'day', day: 20 },
          salary: null,
          holidays: [],
          holidayCountry: null,
        })),
      };

      expect(await named(null, RENT_AND_TAXI, payPeriods)).toBe('Taxi');
    });
  });

  it('says nothing when every current-month category already has a budget', async () => {
    const analyzer = new FinancialAnalyzer(
      createTransactionRepository({
        categoryRows: [categoryRow('cat-1', 'Аренда', 0, 900)],
      }),
      createBudgetRepository(['cat-1']),
      createNetWorthService(),
      createRates(),
      createWorkspaceRepository(),
    );

    const results = await analyzer.analyze(CONTEXT);

    expect(results.some(item => item.type === InsightType.CATEGORY_DOMINANCE)).toBe(false);
  });

  it('warns when the savings rate drops by more than the threshold', async () => {
    const analyzer = new FinancialAnalyzer(
      createTransactionRepository({
        monthlyTotals: [
          { income: '1000', spent: '900' }, // 10%
          { income: '1000', spent: '600' }, // 40%
        ],
      }),
      createBudgetRepository([]),
      createNetWorthService(),
      createRates(),
      createWorkspaceRepository(),
    );

    const results = await analyzer.analyze(CONTEXT);
    const savings = results.find(item => item.type === InsightType.SAVINGS_RATE_TREND);

    expect(savings).toMatchObject({
      messageKey: 'trend.savings_rate_down',
      messageParams: { rate: 10, diff: 30 },
      severity: InsightSeverity.WARN,
    });
  });

  it('keeps the other advice when one currency has no rate in the same months', async () => {
    const analyzer = new FinancialAnalyzer(
      createTransactionRepository({
        categoryRows: [
          categoryRow('cat-2', 'Travel', 0, 400),
          categoryRow('cat-2', 'Travel', 1, 100),
          categoryRow('cat-2', 'Travel', 2, 100),
          categoryRow('cat-2', 'Travel', 3, 100),
          categoryRow('cat-3', 'Gifts', 0, 900, 'XYZ'),
          categoryRow('cat-3', 'Gifts', 1, 100),
          categoryRow('cat-3', 'Gifts', 2, 100),
          categoryRow('cat-3', 'Gifts', 3, 100),
        ],
        // The same unrated currency is in the savings-rate months: that signal is unknown.
        monthlyTotals: [
          { income: '1000', spent: '900', currency: 'XYZ' },
          { income: '1000', spent: '600', currency: 'XYZ' },
        ],
      }),
      createBudgetRepository(['cat-2', 'cat-3']),
      createNetWorthService(),
      createRates(),
      createWorkspaceRepository(),
    );

    const results = await analyzer.analyze(CONTEXT);

    expect(results.some(item => item.type === InsightType.SAVINGS_RATE_TREND)).toBe(false);
    expect(
      results.find(item => item.type === InsightType.SPENDING_TREND_UP)?.messageParams,
    ).toMatchObject({ category: 'Travel' });
  });

  it('derives every figure from confirmed transactions only', async () => {
    const transactions = createTransactionRepository({});
    const analyzer = new FinancialAnalyzer(
      transactions,
      createBudgetRepository([]),
      createNetWorthService(),
      createRates(),
      createWorkspaceRepository(),
    );

    await analyzer.analyze(CONTEXT);

    // Every query: the category totals and each monthly total.
    expect(transactions.builders.length).toBeGreaterThan(1);
    for (const builder of transactions.builders) {
      expect(builder.andWhere).toHaveBeenCalledWith(flowsSql('t'));
    }
  });

  it('says 0% kept, not a negative share, when spending passed income', async () => {
    const analyzer = new FinancialAnalyzer(
      createTransactionRepository({
        monthlyTotals: [
          { income: '1000', spent: '1200' }, // -20%
          { income: '1000', spent: '600' }, // 40%
        ],
      }),
      createBudgetRepository([]),
      createNetWorthService(),
      createRates(),
      createWorkspaceRepository(),
    );

    const results = await analyzer.analyze(CONTEXT);
    const savings = results.find(item => item.type === InsightType.SAVINGS_RATE_TREND);

    expect(savings?.messageParams).toEqual({ rate: 0, diff: 60 });
  });

  it('reports a rising savings rate as information, not a warning', async () => {
    const analyzer = new FinancialAnalyzer(
      createTransactionRepository({
        monthlyTotals: [
          { income: '1000', spent: '500' }, // 50%
          { income: '1000', spent: '800' }, // 20%
        ],
      }),
      createBudgetRepository([]),
      createNetWorthService(),
      createRates(),
      createWorkspaceRepository(),
    );

    const results = await analyzer.analyze(CONTEXT);
    const savings = results.find(item => item.type === InsightType.SAVINGS_RATE_TREND);

    expect(savings).toMatchObject({
      messageKey: 'trend.savings_rate_up',
      messageParams: { rate: 50, diff: 30 },
      severity: InsightSeverity.INFO,
    });
    // The last finished month: a running one says nothing yet.
    const now = new Date();
    const judged = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    expect(savings?.data).toMatchObject({
      month: `${judged.getFullYear()}-${String(judged.getMonth() + 1).padStart(2, '0')}`,
    });
  });

  it('stays quiet on a small savings-rate move', async () => {
    const analyzer = new FinancialAnalyzer(
      createTransactionRepository({
        monthlyTotals: [
          { income: '1000', spent: '700' }, // 30%
          { income: '1000', spent: '680' }, // 32%
        ],
      }),
      createBudgetRepository([]),
      createNetWorthService(),
      createRates(),
      createWorkspaceRepository(),
    );

    const results = await analyzer.analyze(CONTEXT);

    expect(results.some(item => item.type === InsightType.SAVINGS_RATE_TREND)).toBe(false);
  });

  it('warns when more than a fifth of capital sits at risk', async () => {
    const analyzer = new FinancialAnalyzer(
      createTransactionRepository({}),
      createBudgetRepository([]),
      createNetWorthService(35),
      createRates(),
      createWorkspaceRepository(),
    );

    const results = await analyzer.analyze(CONTEXT);
    const risky = results.find(item => item.type === InsightType.RISKY_ALLOCATION);

    expect(risky).toMatchObject({
      messageKey: 'pattern.risky_allocation',
      messageParams: { percent: 35, threshold: 20 },
      severity: InsightSeverity.WARN,
    });
  });

  it('stays quiet while the risky share is within the rule', async () => {
    const analyzer = new FinancialAnalyzer(
      createTransactionRepository({}),
      createBudgetRepository([]),
      createNetWorthService(20),
      createRates(),
      createWorkspaceRepository(),
    );

    const results = await analyzer.analyze(CONTEXT);

    expect(results.some(item => item.type === InsightType.RISKY_ALLOCATION)).toBe(false);
  });

  it('says nothing about risk in a workspace that has classified nothing', async () => {
    const analyzer = new FinancialAnalyzer(
      createTransactionRepository({}),
      createBudgetRepository([]),
      createNetWorthService(0),
      createRates(),
      createWorkspaceRepository(),
    );

    const results = await analyzer.analyze(CONTEXT);

    expect(results.some(item => item.type === InsightType.RISKY_ALLOCATION)).toBe(false);
  });

  it('skips the savings rate when a month had no income to take a share of', async () => {
    const analyzer = new FinancialAnalyzer(
      createTransactionRepository({
        monthlyTotals: [
          { income: '0', spent: '400' },
          { income: '1000', spent: '500' },
        ],
      }),
      createBudgetRepository([]),
      createNetWorthService(),
      createRates(),
      createWorkspaceRepository(),
    );

    const results = await analyzer.analyze(CONTEXT);

    expect(results.some(item => item.type === InsightType.SAVINGS_RATE_TREND)).toBe(false);
  });
});
