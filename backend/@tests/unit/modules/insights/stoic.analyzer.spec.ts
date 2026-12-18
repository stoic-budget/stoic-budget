import { InsightCategory, InsightSeverity, InsightType } from '@/entities/insight.entity';
import type { StoicBalance } from '@/modules/budgets/stoic/stoic-ledger.service';
import { StoicAnalyzer } from '@/modules/insights/analyzers/stoic.analyzer';
import {
  balance,
  behavior,
  category,
  leisureHeavy,
  month,
  onPlan,
  SEPT_20,
} from './stoic-fixtures';

function analyzerWith(
  ledgerBalance: StoicBalance,
  options: {
    goalsFail?: boolean;
    goals?: unknown[];
    shortfallDate?: string | null;
    /** `null`: the reserve is unknown (a currency with no rate). */
    reserve?: number | null;
    lowestBalance?: number | null;
    unconfirmedRows?: number;
    /** The month before the judged one lost its income; `missing` names a currency left out. */
    incomeDrop?: { missing: Array<{ currency: string; firstDay: string }> };
    rulesFail?: boolean;
  } = {},
) {
  const ledger = { monthlyBalance: vi.fn(async () => ledgerBalance) };
  const behaviorService = {
    load: vi.fn(async () =>
      behavior({
        unconfirmedRows: options.unconfirmedRows ?? 0,
        ...(options.incomeDrop
          ? {
              missing: options.incomeDrop.missing,
              cashFlow: [
                { month: '2026-09', income: 100, expense: 100 },
                { month: '2026-08', income: 3500, expense: 3100 },
                { month: '2026-07', income: 5000, expense: 3000 },
                { month: '2026-06', income: 5000, expense: 3000 },
                { month: '2026-05', income: 5000, expense: 3000 },
              ],
            }
          : {}),
      }),
    ),
    reserve: vi.fn(async () => (options.reserve === undefined ? 100000 : options.reserve)),
  };
  const goalsService = {
    findAll: vi.fn(async () => {
      if (options.goalsFail) {
        throw new Error('goals down');
      }
      return options.goals ?? [];
    }),
  };
  const goalPaceService = {
    assess: vi.fn(async () => ({
      verdict: 'fine',
      plan: {
        status: 'no_deadline',
        requiredPerMonth: null,
        pace: { perMonth: 0 },
        forecast: { monthsLate: null },
        capacity: { free: 0 },
      },
    })),
  };
  const forecastService = {
    getForecast: vi.fn(async () => ({
      openingBalance: 100000,
      shortfallDate: options.shortfallDate ?? null,
      lowestBalance: options.lowestBalance === undefined ? -250 : options.lowestBalance,
    })),
  };
  const ruleHealthService = {
    load: vi.fn(async () => {
      if (options.rulesFail) {
        throw new Error('rules down');
      }
      return {
        broken: [],
        contradicted: [],
        worthWriting: null,
        idle: [],
        filed: { byRule: 0, total: 0 },
      };
    }),
  };
  const analyzer = new StoicAnalyzer(
    ledger as any,
    behaviorService as any,
    goalsService as any,
    goalPaceService as any,
    { get: () => forecastService } as any,
    ruleHealthService as any,
  );
  return { analyzer, ledger, behaviorService, goalPaceService };
}

const context = { userId: 'user-1', workspaceId: 'ws-1' };

describe('StoicAnalyzer', () => {
  it('stays silent without a workspace', async () => {
    const { analyzer, ledger } = analyzerWith(balance([]));
    expect(await analyzer.analyze({ userId: 'user-1', workspaceId: null }, SEPT_20)).toEqual([]);
    expect(ledger.monthlyBalance).not.toHaveBeenCalled();
  });

  it('writes reflection, not alarms, with a wording variant and the workspace currency', async () => {
    const { analyzer } = analyzerWith(balance([month(0, leisureHeavy), month(1, onPlan)]));

    const [insight] = await analyzer.analyze(context, SEPT_20);

    expect(insight).toMatchObject({
      type: InsightType.STOIC_INTENT_GAP,
      category: InsightCategory.STOIC,
      severity: InsightSeverity.INFO,
      messageKey: 'stoic.leisure_over_plan',
      messageParams: expect.objectContaining({ planned: 10, actual: 31, currency: 'EUR' }),
      deduplicationKey: 'stoic:leisure_over_plan:ws-1::2026-09',
    });
    const variant = (insight as { messageParams: { variant: number } }).messageParams.variant;
    expect(variant).toBeGreaterThanOrEqual(0);
    expect(variant).toBeLessThan(5);
  });

  it('rotates the wording from one month to the next', async () => {
    const variants = new Set<number>();
    for (const day of [new Date(2026, 5, 20), new Date(2026, 6, 20), new Date(2026, 7, 20)]) {
      const { analyzer } = analyzerWith(balance([month(0, leisureHeavy), month(1, onPlan)]));
      const [insight] = await analyzer.analyze(context, day);
      variants.add((insight as { messageParams: { variant: number } }).messageParams.variant);
    }
    expect(variants.size).toBe(3);
  });

  it('shows the most important first and never more than five', async () => {
    const lowVirtue = { necessity: 900, work: 400, virtue: 10, leisure: 400 };
    const { analyzer } = analyzerWith(
      balance(
        [
          month(0, lowVirtue, { overBudgetCategoryIds: ['cat-1'] }),
          month(1, lowVirtue, { overBudgetCategoryIds: ['cat-1'] }),
          month(2, lowVirtue, { overBudgetCategoryIds: ['cat-1'] }),
        ],
        [category(), category({ id: 'x', stoicClass: null, source: null })],
      ),
      { shortfallDate: '2026-10-05' },
    );

    const insights = await analyzer.analyze(context, SEPT_20);

    expect(insights.length).toBe(5);
    expect(insights.map(item => (item as { messageKey: string }).messageKey)).toEqual([
      'stoic.shortfall',
      'stoic.total_over_plan',
      'stoic.repeated_overrun',
      'stoic.leisure_habit',
      'stoic.virtue_neglected',
    ]);
  });

  it('praises a clean month once, and never next to a serious correction', async () => {
    const good = analyzerWith(balance([month(0, onPlan), month(1, onPlan), month(2, onPlan)]));
    const goodInsights = await good.analyzer.analyze(context, SEPT_20);
    expect(goodInsights.filter(item => item.type === InsightType.STOIC_PRAISE)).toHaveLength(1);
    expect(goodInsights[0].type).toBe(InsightType.STOIC_PRAISE);
    expect(goodInsights[0].deduplicationKey).toBe('stoic:praise:ws-1::2026-09');

    const bad = analyzerWith(balance([month(0, leisureHeavy), month(1, onPlan)]));
    const badInsights = await bad.analyzer.analyze(context, SEPT_20);
    expect(badInsights.map(item => item.type)).not.toContain(InsightType.STOIC_PRAISE);
  });

  it('praises nothing while rows of the judged month wait in Review', async () => {
    const { analyzer } = analyzerWith(balance([month(0, onPlan), month(1, onPlan)]), {
      unconfirmedRows: 3,
    });

    const insights = await analyzer.analyze(context, SEPT_20);

    expect(insights.map(item => item.type)).not.toContain(InsightType.STOIC_PRAISE);
  });

  it('asks a date only of a goal that has had time to move', async () => {
    const undated = (id: string, createdAt: Date) => ({
      id,
      name: id,
      percent: 10,
      isReached: false,
      targetDate: null,
      createdAt,
    });
    const { analyzer } = analyzerWith(balance([month(0, onPlan)]), {
      goals: [undated('Just set', new Date(2026, 8, 10)), undated('Old', new Date(2026, 5, 1))],
    });

    const insights = await analyzer.analyze(context, SEPT_20);

    const card = insights.find(item => item.messageKey === 'stoic.goal_no_date');
    expect(card?.messageParams).toMatchObject({ goal: 'Old', percent: 10 });
  });

  it('asks nothing of a goal marked done, even one its spending left short', async () => {
    const goal = (id: string, completedAt: string | null) => ({
      id,
      name: id,
      percent: 10,
      isReached: false,
      targetDate: null,
      createdAt: new Date(2026, 5, 1),
      completedAt,
    });
    const { analyzer, goalPaceService } = analyzerWith(balance([month(0, onPlan)]), {
      goals: [goal('Bought already', '2026-09-01T10:00:00Z'), goal('Still saving', null)],
    });

    const insights = await analyzer.analyze(context, SEPT_20);

    const card = insights.find(item => item.messageKey === 'stoic.goal_no_date');
    expect(card?.messageParams).toMatchObject({ goal: 'Still saving' });
    expect(goalPaceService.assess).not.toHaveBeenCalledWith(
      'Bought already',
      expect.anything(),
      expect.anything(),
    );
  });

  it('keeps going when the rules cannot be read', async () => {
    const { analyzer } = analyzerWith(balance([month(0, leisureHeavy)]), { rulesFail: true });

    const insights = await analyzer.analyze(context, SEPT_20);

    expect(insights.map(item => (item as { messageKey: string }).messageKey)).toContain(
      'stoic.leisure_over_plan',
    );
  });

  it('keeps going when one data source fails', async () => {
    const { analyzer } = analyzerWith(balance([month(0, leisureHeavy)]), { goalsFail: true });

    const insights = await analyzer.analyze(context, SEPT_20);

    expect(insights.map(item => (item as { messageKey: string }).messageKey)).toContain(
      'stoic.leisure_over_plan',
    );
  });

  it.each([
    ['the reserve', { reserve: null }],
    ['the forecast', { lowestBalance: null }],
  ])('says nothing of a shortfall while %s is unknown', async (_name, unknown) => {
    const { analyzer } = analyzerWith(balance([month(0, leisureHeavy)]), {
      shortfallDate: '2026-10-05',
      ...unknown,
    });

    const keys = (await analyzer.analyze(context, SEPT_20)).map(
      item => (item as { messageKey: string }).messageKey,
    );

    expect(keys).not.toContain('stoic.shortfall');
  });

  it('judges no income habit from figures that left a currency with no rate out', async () => {
    const keysOf = async (missing: Array<{ currency: string; firstDay: string }>) => {
      const { analyzer } = analyzerWith(balance([month(0, onPlan)]), { incomeDrop: { missing } });
      return (await analyzer.analyze(context, SEPT_20)).map(
        item => (item as { messageKey: string }).messageKey,
      );
    };

    expect(await keysOf([])).toContain('stoic.income_drop');
    expect(await keysOf([{ currency: 'XTS', firstDay: '2026-08-02' }])).not.toContain(
      'stoic.income_drop',
    );
  });

  it('reflects on nothing while a budget or a spending day has no rate', async () => {
    const unrated = { ...balance([month(0, leisureHeavy)]), missing: [{ currency: 'XTS', firstDay: '2026-09-01' }] };
    const { analyzer } = analyzerWith(unrated);

    expect(await analyzer.analyze(context, SEPT_20)).toEqual([]);
  });

  it('judges the previous month early in the month and expires on the 10th', async () => {
    const { analyzer, behaviorService } = analyzerWith(
      balance([month(0, { leisure: 50 }), month(1, leisureHeavy)]),
    );

    const [insight] = await analyzer.analyze(context, new Date(2026, 8, 3));

    expect(insight).toMatchObject({
      messageKey: 'stoic.leisure_over_plan',
      deduplicationKey: 'stoic:leisure_over_plan:ws-1::2026-08',
      expiresAt: new Date(2026, 8, 10),
    });
    expect(behaviorService.load).toHaveBeenCalledWith('ws-1', 'EUR', new Date(2026, 7, 1));
  });
});
