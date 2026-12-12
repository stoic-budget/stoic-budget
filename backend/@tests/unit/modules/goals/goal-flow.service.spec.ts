import type { Mock } from 'vitest';
import { flowsSql } from '@/common/utils/counted-transactions.util';
import { NotFoundException } from '@nestjs/common';
import { BudgetPeriodType } from '@/entities/budget.entity';
import { GoalFlowService } from '@/modules/goals/goal-flow.service';

const WORKSPACE_ID = 'workspace-1';
const GOAL_ID = 'goal-1';

interface Rows {
  categories?: Array<{ categoryId: string; currency: string; total: string }>;
  merchants?: Array<{
    categoryId: string;
    merchant: string | null;
    currency: string;
    total: string;
  }>;
  cash?: Array<{ currency: string; total: string; count: string }>;
  /** Category rows of every window after the month's, where they differ from it. */
  native?: Array<{ categoryId: string; currency: string; total: string }>;
}

/**
 * One builder mock serves both transaction queries. Which rows come back is
 * decided by whether the caller asked for the merchant alias, mirroring how the
 * service distinguishes its two aggregates.
 */
function createTransactionRepo(rows: Rows) {
  const calls: string[][] = [];
  /** Every condition each transaction query was given, one list per query. */
  const conditions: string[][] = [];

  let categoryQueries = 0;

  const createQueryBuilder = vi.fn(() => {
    const aliases: string[] = [];
    const clauses: string[] = [];
    calls.push(aliases);
    conditions.push(clauses);
    const builder: Record<string, unknown> = {
      select: vi.fn(() => builder),
      addSelect: vi.fn((_expression: string, alias: string) => {
        aliases.push(alias);
        return builder;
      }),
      where: vi.fn(() => builder),
      andWhere: vi.fn((clause: string) => {
        clauses.push(clause);
        return builder;
      }),
      groupBy: vi.fn(() => builder),
      addGroupBy: vi.fn(() => builder),
      setParameter: vi.fn(() => builder),
      getRawMany: vi.fn(async () => {
        if (aliases.includes('merchant')) return rows.merchants ?? [];
        categoryQueries += 1;
        return (categoryQueries > 1 && rows.native) || (rows.categories ?? []);
      }),
    };
    return builder;
  });

  return { repo: { createQueryBuilder } as never, createQueryBuilder, conditions };
}

function createService(options: {
  goal?: Record<string, unknown> | null;
  budgets?: Array<Record<string, unknown>>;
  categories?: Array<{ id: string; name: string; parentId: string | null }>;
  rows?: Rows;
  contributed?: string;
  /** The followed account's status, when the goal follows one. */
  accountStatus?: 'following' | 'no_rate';
  accountCurrency?: string;
  workspaceCurrency?: string | null;
  rate?: number;
}) {
  const {
    repo: transactionRepository,
    createQueryBuilder,
    conditions,
  } = createTransactionRepo(
    options.rows ?? {},
  );

  const goalRepository = {
    findOne: vi.fn(async () => options.goal ?? null),
  } as never;

  // What the goal has: its contributions, or the followed account's balance.
  const progressService = {
    progress: vi.fn(
      async () =>
        new Map([
          [
            GOAL_ID,
            {
              amount: Number(options.contributed ?? 0),
              account: options.accountStatus
                ? { status: options.accountStatus, currency: options.accountCurrency ?? 'KZT' }
                : null,
              since: null,
            },
          ],
        ]),
    ),
  } as never;

  const budgetRepository = {
    find: vi.fn(async () => options.budgets ?? []),
  } as never;

  const dataEntryRepository = {
    createQueryBuilder: vi.fn(() => {
      const builder: Record<string, unknown> = {
        select: vi.fn(() => builder),
        addSelect: vi.fn(() => builder),
        where: vi.fn(() => builder),
        andWhere: vi.fn(() => builder),
        groupBy: vi.fn(() => builder),
        addGroupBy: vi.fn(() => builder),
        getRawMany: vi.fn(async () => options.rows?.cash ?? []),
      };
      return builder;
    }),
  } as never;

  const workspaceRepository = {
    findOne: vi.fn(async () => ({ currency: options.workspaceCurrency ?? 'KZT' })),
  } as never;

  const categoriesService = {
    findAll: vi.fn(async () => options.categories ?? []),
  } as never;

  const exchangeRatesService = {
    // ZZQ is the currency nobody has a rate for.
    getRateOrNull: vi.fn(async (from: string) => (from === 'ZZQ' ? null : (options.rate ?? 1))),
  } as never;

  return {
    service: new GoalFlowService(
      goalRepository,
      progressService,
      budgetRepository,
      transactionRepository,
      dataEntryRepository,
      workspaceRepository,
      categoriesService,
      exchangeRatesService,
    ),
    createQueryBuilder,
    conditions,
    exchangeRatesService: exchangeRatesService as unknown as { getRateOrNull: Mock },
  };
}

const goal = {
  id: GOAL_ID,
  workspaceId: WORKSPACE_ID,
  name: 'Renovation',
  targetAmount: 1000,
  currency: 'KZT',
  targetDate: '2027-01-01',
};

const budget = (overrides: Record<string, unknown> = {}) => ({
  id: 'budget-1',
  workspaceId: WORKSPACE_ID,
  name: 'Materials',
  categoryId: 'category-1',
  limitAmount: 500,
  currency: 'KZT',
  periodType: BudgetPeriodType.MONTHLY,
  category: { id: 'category-1', name: 'Home', color: '#123456', icon: 'home' },
  ...overrides,
});

describe('GoalFlowService', () => {
  const anchor = new Date(2026, 4, 8);

  it('refuses a goal that belongs to another workspace', async () => {
    const { service } = createService({ goal: null });

    await expect(service.getFlow(GOAL_ID, WORKSPACE_ID, undefined, anchor)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('has no progress, not 0, for a goal following an account with no rate', async () => {
    const { service } = createService({ goal, accountStatus: 'no_rate' });

    const result = await service.getFlow(GOAL_ID, WORKSPACE_ID, undefined, anchor);

    expect(result.goal).toMatchObject({ currentAmount: null, remaining: null });
  });

  it('reads the progress of a followed account that has a rate', async () => {
    const { service } = createService({ goal, accountStatus: 'following', contributed: '400' });

    const result = await service.getFlow(GOAL_ID, WORKSPACE_ID, undefined, anchor);

    expect(result.goal).toMatchObject({ currentAmount: 400, remaining: 600 });
  });

  it('counts spending filed under a subcategory against the parent budget', async () => {
    const { service } = createService({
      goal,
      budgets: [budget()],
      categories: [
        { id: 'category-1', name: 'Home', parentId: null },
        { id: 'category-1a', name: 'Tiles', parentId: 'category-1' },
      ],
      rows: {
        categories: [{ categoryId: 'category-1a', currency: 'KZT', total: '120' }],
      },
    });

    const result = await service.getFlow(GOAL_ID, WORKSPACE_ID, undefined, anchor);

    expect(result.actualTotal).toBe(120);
    expect(result.nodes.find(node => node.id === 'budget-1' || node.kind === 'budget')?.actual).toBe(
      120,
    );
    expect(result.nodes.some(node => node.id === 'category:category-1a')).toBe(true);
  });

  it('counts only the spending the user confirmed', async () => {
    const { service, conditions } = createService({
      goal,
      budgets: [budget()],
      categories: [{ id: 'category-1', name: 'Home', parentId: null }],
    });

    await service.getFlow(GOAL_ID, WORKSPACE_ID, undefined, anchor);

    expect(conditions.length).toBeGreaterThan(0);
    for (const clauses of conditions) {
      expect(clauses).toContain(flowsSql('t'));
    }
  });

  it('converts every currency into the workspace currency', async () => {
    const { service, exchangeRatesService } = createService({
      goal,
      budgets: [budget({ currency: 'USD', limitAmount: 100 })],
      categories: [{ id: 'category-1', name: 'Home', parentId: null }],
      rows: {
        categories: [{ categoryId: 'category-1', currency: 'USD', day: '2026-05-04', total: '10' }],
      },
      workspaceCurrency: 'KZT',
      rate: 500,
    });

    const result = await service.getFlow(GOAL_ID, WORKSPACE_ID, undefined, anchor);

    expect(result.currency).toBe('KZT');
    expect(result.actualTotal).toBe(5000);
    expect(result.plannedTotal).toBe(50000);
    // The limit is a plan, at today's rate; what was spent converts at its own day's rate.
    const lookups = exchangeRatesService.getRateOrNull.mock.calls;
    expect(lookups).toContainEqual(['USD', 'KZT', undefined, WORKSPACE_ID]);
    expect(lookups).toContainEqual(['USD', 'KZT', '2026-05-04', WORKSPACE_ID]);
  });

  it('counts a row with a blank currency code in the workspace currency, not in a currency named ""', async () => {
    const { service, exchangeRatesService } = createService({
      goal,
      budgets: [budget({ currency: 'KZT', limitAmount: 100 })],
      categories: [{ id: 'category-1', name: 'Home', parentId: null }],
      rows: {
        categories: [
          { categoryId: 'category-1', currency: '', day: '2026-05-04', total: '10' },
          { categoryId: 'category-1', currency: '  ', day: '2026-05-05', total: '20' },
        ],
      },
      workspaceCurrency: 'KZT',
      rate: 500,
    });

    const result = await service.getFlow(GOAL_ID, WORKSPACE_ID, undefined, anchor);

    expect(result.actualTotal).toBe(30);
    const lookups = exchangeRatesService.getRateOrNull.mock.calls.map(call => call[0]);
    expect(lookups.filter(code => code.trim() === '')).toEqual([]);
  });

  it('puts a weekly limit on the same monthly axis as a monthly one', async () => {
    const { service } = createService({
      goal,
      budgets: [budget({ periodType: BudgetPeriodType.WEEKLY, limitAmount: 120 })],
      categories: [{ id: 'category-1', name: 'Home', parentId: null }],
    });

    const result = await service.getFlow(GOAL_ID, WORKSPACE_ID, undefined, anchor);

    expect(result.plannedTotal).toBeCloseTo(520, 2);
    expect(result.budgets[0].limitAmount).toBe(120);
    expect(result.budgets[0].periodType).toBe(BudgetPeriodType.WEEKLY);
  });

  it('rolls merchants past the top five into one unnamed node', async () => {
    const merchants = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((name, index) => ({
      categoryId: 'category-1',
      merchant: name,
      currency: 'KZT',
      total: String(100 - index),
    }));

    const { service } = createService({
      goal,
      budgets: [budget()],
      categories: [{ id: 'category-1', name: 'Home', parentId: null }],
      rows: {
        categories: [{ categoryId: 'category-1', currency: 'KZT', total: '679' }],
        merchants,
      },
    });

    const result = await service.getFlow(GOAL_ID, WORKSPACE_ID, undefined, anchor);

    const leaves = result.nodes.filter(node => node.kind === 'merchant');
    const other = result.nodes.find(node => node.kind === 'other');
    expect(leaves).toHaveLength(5);
    expect(other?.mergedCount).toBe(2);
    // 95 + 94, the tail the chart no longer draws individually.
    expect(other?.actual).toBe(189);
    expect(other?.name).toBe('');
  });

  it('reports cash outside the tree instead of quietly dropping it', async () => {
    const { service } = createService({
      goal,
      budgets: [budget()],
      categories: [{ id: 'category-1', name: 'Home', parentId: null }],
      rows: {
        categories: [{ categoryId: 'category-1', currency: 'KZT', total: '100' }],
        cash: [{ currency: 'KZT', total: '40', count: '3' }],
      },
    });

    const result = await service.getFlow(GOAL_ID, WORKSPACE_ID, undefined, anchor);

    expect(result.actualTotal).toBe(100);
    expect(result.excluded).toEqual({ cashAmount: 40, cashEntryCount: 3 });
  });

  it('does not issue more queries as the goal gains budgets of the same period', async () => {
    const oneBudget = createService({
      goal,
      budgets: [budget()],
      categories: [{ id: 'category-1', name: 'Home', parentId: null }],
    });
    await oneBudget.service.getFlow(GOAL_ID, WORKSPACE_ID, undefined, anchor);

    const fourBudgets = createService({
      goal,
      budgets: [
        budget(),
        budget({ id: 'budget-2', categoryId: 'category-2' }),
        budget({ id: 'budget-3', categoryId: 'category-3' }),
        budget({ id: 'budget-4', categoryId: 'category-4' }),
      ],
      categories: [
        { id: 'category-1', name: 'Home', parentId: null },
        { id: 'category-2', name: 'Tools', parentId: null },
        { id: 'category-3', name: 'Paint', parentId: null },
        { id: 'category-4', name: 'Labour', parentId: null },
      ],
    });
    await fourBudgets.service.getFlow(GOAL_ID, WORKSPACE_ID, undefined, anchor);

    expect(fourBudgets.createQueryBuilder).toHaveBeenCalledTimes(
      oneBudget.createQueryBuilder.mock.calls.length,
    );
  });

  it('echoes the requested month and reports the budget native window alongside it', async () => {
    const { service } = createService({
      goal,
      budgets: [budget({ periodType: BudgetPeriodType.QUARTERLY, limitAmount: 3000 })],
      categories: [{ id: 'category-1', name: 'Home', parentId: null }],
    });

    const result = await service.getFlow(GOAL_ID, WORKSPACE_ID, '2026-02', anchor);

    expect(result.month).toBe('2026-02');
    expect(result.plannedTotal).toBe(1000);
    expect(result.budgets[0].nativePeriod.start).toBe('2026-01-01');
    expect(result.budgets[0].nativePeriod.end).toBe('2026-03-31');
  });

  it('keeps an untouched budget on the chart rather than dropping the edge', async () => {
    const { service } = createService({
      goal,
      budgets: [budget()],
      categories: [{ id: 'category-1', name: 'Home', parentId: null }],
      rows: { categories: [] },
    });

    const result = await service.getFlow(GOAL_ID, WORKSPACE_ID, undefined, anchor);

    expect(result.links).toContainEqual({
      source: `goal:${GOAL_ID}`,
      target: 'budget:budget-1',
      value: 0,
    });
    expect(result.variance).toBe(-500);
  });
});

describe('GoalFlowService without a rate', () => {
  const anchor = new Date(2026, 4, 8);
  const spend = (categoryId: string, currency: string, total: string, merchant?: string) => ({
    categoryId,
    currency,
    total,
    ...(merchant ? { merchant } : {}),
  });
  const flow = (rows: Rows, extra: Partial<Parameters<typeof createService>[0]> = {}) =>
    createService({
      goal,
      budgets: [budget()],
      categories: [
        { id: 'category-1', name: 'Home', parentId: null },
        { id: 'child', name: 'Paint', parentId: 'category-1' },
      ],
      rows,
      ...extra,
    }).service.getFlow(GOAL_ID, WORKSPACE_ID, undefined, anchor);

  const rows: Rows = {
    categories: [spend('category-1', 'KZT', '100'), spend('child', 'ZZQ', '40')],
    merchants: [
      { categoryId: 'category-1', merchant: 'acme', currency: 'KZT', total: '100' },
      { categoryId: 'child', merchant: 'kiosk', currency: 'ZZQ', total: '40' },
    ],
  };

  it('keeps a category made only of unrated rows, with no figure for it or its merchant', async () => {
    const result = await flow(rows);
    const node = (id: string) => result.nodes.find(item => item.id === id);

    expect(node('category:child')).toMatchObject({ actual: null, incomplete: true });
    expect(node('merchant:child:kiosk')).toMatchObject({ actual: null, incomplete: true });
    expect(node('budget:budget-1')).toMatchObject({ actual: null, incomplete: true });
    expect(node(`goal:${GOAL_ID}`)).toMatchObject({ actual: null, incomplete: true });
    expect(node('category:category-1')).toMatchObject({ actual: 100 });
    expect(result.links.map(link => [link.target, link.value])).toEqual(
      expect.arrayContaining([
        ['budget:budget-1', null],
        ['category:child', null],
        ['merchant:child:kiosk', null],
        ['category:category-1', 100],
      ]),
    );
  });

  it('never rolls an unrated merchant into a figure of the "other" node', async () => {
    const many = Array.from({ length: 6 }, (_, index) =>
      spend('category-1', 'KZT', String(100 - index), `shop-${index}`),
    );
    const result = await flow({
      categories: [spend('category-1', 'KZT', '585'), spend('category-1', 'ZZQ', '40')],
      merchants: [...many, spend('category-1', 'ZZQ', '40', 'kiosk')] as Rows['merchants'],
    });

    expect(result.nodes.find(item => item.id === 'merchant:category-1:kiosk')).toMatchObject({
      actual: null,
    });
  });

  it('has no cash figure while a cash entry has no rate, and names its currency', async () => {
    const result = await flow({
      cash: [
        { currency: 'KZT', total: '10', count: '1' },
        { currency: 'ZZQ', total: '5', count: '1' },
      ],
    });

    expect(result.excluded).toEqual({ cashAmount: null, cashEntryCount: 2 });
    expect(result.missing.map(gap => gap.currency)).toEqual(['ZZQ']);
  });

  it("names the followed account's currency when it has no rate to the goal's", async () => {
    const result = await flow({}, { accountStatus: 'no_rate', accountCurrency: 'zzm' });

    expect(result.missing.map(gap => gap.currency)).toEqual(['ZZM']);
  });

  it("names a currency found only in a budget's own, longer window", async () => {
    const result = await createService({
      goal,
      budgets: [budget({ periodType: BudgetPeriodType.QUARTERLY })],
      categories: [{ id: 'category-1', name: 'Home', parentId: null }],
      rows: { categories: [], native: [spend('category-1', 'ZZQ', '40')] },
    }).service.getFlow(GOAL_ID, WORKSPACE_ID, '2026-02', anchor);

    expect(result.budgets[0].nativePeriod.actual).toBeNull();
    expect(result.missing.map(gap => gap.currency)).toEqual(['ZZQ']);
  });
});
