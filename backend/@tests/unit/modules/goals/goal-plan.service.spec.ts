import { flowsSql } from '@/common/utils/counted-transactions.util';
import { NotFoundException } from '@nestjs/common';
import { BudgetPeriodType } from '@/entities/budget.entity';
import type { PayPeriodContext } from '@/contracts';
import { GoalPlanService } from '@/modules/goals/goal-plan.service';
import { dayKey } from '@/modules/pay-period/pay-period-dates';

const WORKSPACE_ID = 'workspace-1';
const GOAL_ID = 'goal-1';

/** Mid-May 2026, so the history window is February through April. */
const NOW = new Date(2026, 4, 8);

interface Options {
  goal?: Record<string, unknown> | null;
  /** Total contributed, and the part of it inside the history window. */
  contributed?: { total: string; inWindow: string; thisMonth?: number };
  budgets?: Array<Record<string, unknown>>;
  income?: Array<{ currency: string; total: string }>;
  estimatedTotal?: number;
  workspaceCurrency?: string;
  rate?: number;
  /** Collects the conditions the income query was given. */
  incomeClauses?: string[];
  /** The workspace's month rule (Settings → Start of the month). */
  payPeriod?: PayPeriodContext;
  /** When the followed account's history begins; null for a goal counting contributions. */
  since?: Date | null;
  /** The followed account as progress answers it. */
  account?: Record<string, unknown>;
  /** Collects the [from, before) bounds the pace was read over. */
  window?: string[];
  /** The same for the running month. */
  monthWindow?: string[];
}

function createService(options: Options) {
  const goalRepository = {
    findOne: vi.fn(async () => options.goal ?? null),
  } as never;

  // What the goal has, and what it moved by inside the history window. The
  // progress service is what decides between contributions and an account.
  const progressService = {
    progress: vi.fn(async () =>
      new Map([
        [
          GOAL_ID,
          { amount: Number(options.contributed?.total ?? 0), account: options.account ?? null, since: options.since ?? null },
        ],
      ]),
    ),
    movedBetween: vi.fn(async (_workspaceId: string, _goals: unknown, from: string, before: string) => {
      // The running month ends after today; the history behind the pace ends with the last one.
      if (before > dayKey(NOW)) {
        options.monthWindow?.push(from, before);
        return new Map([[GOAL_ID, options.contributed?.thisMonth ?? 0]]);
      }
      options.window?.push(from, before);
      return new Map([[GOAL_ID, Number(options.contributed?.inWindow ?? 0)]]);
    }),
  } as never;

  const transactionRepository = {
    createQueryBuilder: vi.fn(() => {
      const builder: Record<string, unknown> = {
        select: vi.fn(() => builder),
        addSelect: vi.fn(() => builder),
        where: vi.fn(() => builder),
        andWhere: vi.fn((clause: string) => {
          options.incomeClauses?.push(clause);
          return builder;
        }),
        groupBy: vi.fn(() => builder),
        addGroupBy: vi.fn(() => builder),
        getRawMany: vi.fn(async () => options.income ?? []),
      };
      return builder;
    }),
  } as never;

  const budgetRepository = {
    find: vi.fn(async () => options.budgets ?? []),
  } as never;

  const workspaceRepository = {
    findOne: vi.fn(async () => ({ currency: options.workspaceCurrency ?? 'KZT' })),
  } as never;

  const goalItemsService = {
    estimatedTotal: vi.fn(async () => options.estimatedTotal ?? 0),
  } as never;

  const exchangeRatesService = {
    getRateOrNull: vi.fn(async (from: string) => (from === 'ZZQ' ? null : (options.rate ?? 1))),
  } as never;

  return new GoalPlanService(
    goalRepository,
    budgetRepository,
    transactionRepository,
    workspaceRepository,
    goalItemsService,
    exchangeRatesService,
    progressService,
    options.payPeriod
      ? ({ contextFor: vi.fn(async () => options.payPeriod) } as never)
      : undefined,
  );
}

const relocation = {
  id: GOAL_ID,
  name: 'Relocation',
  targetAmount: '3000000',
  currency: 'KZT',
  targetDate: '2026-12-31',
  // Old enough that the full three-month history counts.
  createdAt: new Date(2025, 0, 1),
};

describe('GoalPlanService', () => {
  it('rejects a goal from another workspace', async () => {
    const service = createService({ goal: null });
    await expect(service.getPlan(GOAL_ID, WORKSPACE_ID, NOW)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('splits the remaining amount over the months left, counting the current one', async () => {
    const service = createService({
      goal: relocation,
      contributed: { total: '1200000', inWindow: '0' },
    });

    const plan = await service.getPlan(GOAL_ID, WORKSPACE_ID, NOW);

    // May through December is eight months, and 1.8M is left.
    expect(plan.monthsLeft).toBe(8);
    expect(plan.remaining).toBe(1800000);
    expect(plan.requiredPerMonth).toBe(225000);
  });

  it.each([
    ['its own sum', 225000, 225000],
    ['a part of its sum', 100000, 225000],
    // 1.4M left over the seven months after this one.
    ['more than its sum', 400000, 200000],
    // Taken out: 1.9M left over all eight.
    ['less than nothing', -100000, 237500],
  ])('names one sum all month long: %s is in', async (_case, thisMonth, perMonth) => {
    const service = createService({
      goal: relocation,
      contributed: { total: String(1200000 + thisMonth), inWindow: '0', thisMonth },
    });

    expect((await service.getPlan(GOAL_ID, WORKSPACE_ID, NOW)).requiredPerMonth).toBe(perMonth);
  });

  it('keeps the fils of a KWD workspace in every figure and in the monthly sum (#2157)', async () => {
    const service = createService({
      goal: { ...relocation, currency: 'KWD', targetAmount: '10.006' },
      workspaceCurrency: 'KWD',
      contributed: { total: '1.002', inWindow: '0.003' },
      income: [{ currency: 'KWD', total: '3.004' }],
    });

    const plan = await service.getPlan(GOAL_ID, WORKSPACE_ID, NOW);

    expect(plan.target.declared).toBe(10.006);
    expect(plan.saved).toBe(1.002);
    expect(plan.remaining).toBe(9.004);
    // 9.004 over May through December: 1.1255, counted in fils, not 1.13 in cents.
    expect(plan.requiredPerMonth).toBe(1.126);
    // 0.003 over the three history months.
    expect(plan.pace.perMonth).toBe(0.001);
    // 3.004 of income over the same three months.
    expect(plan.capacity.income).toBe(1.001);
  });

  it('reads what is in over the running month alone, at the rate of the goal', async () => {
    const monthWindow: string[] = [];
    const service = createService({
      goal: { ...relocation, currency: 'XTS' },
      contributed: { total: '1300000', inWindow: '0', thisMonth: 100000 },
      rate: 2,
      monthWindow,
    });

    // (1.7M left + 0.1M in) over eight months, doubled.
    expect((await service.getPlan(GOAL_ID, WORKSPACE_ID, NOW)).requiredPerMonth).toBe(450000);
    expect(monthWindow).toEqual(['2026-05-01', '2026-06-01']);
  });

  it('needs what is left in the last month, and judges the plan by it', async () => {
    const service = createService({
      goal: { ...relocation, targetDate: '2026-05-31' },
      contributed: { total: '2500000', inWindow: '0', thisMonth: 1200000 },
      income: [{ currency: 'KZT', total: '3000000' }],
    });

    const plan = await service.getPlan(GOAL_ID, WORKSPACE_ID, NOW);
    // 1M free a month carries the 500k left; the 1.7M the month began with it would not.
    expect(plan.requiredPerMonth).toBe(500000);
    expect(plan.status).toBe('on_track');
  });

  it('needs nothing more of a goal reached in its last month', async () => {
    const service = createService({
      goal: { ...relocation, targetDate: '2026-05-31' },
      contributed: { total: '3000000', inWindow: '0', thisMonth: 400000 },
    });

    expect((await service.getPlan(GOAL_ID, WORKSPACE_ID, NOW)).requiredPerMonth).toBe(0);
  });

  it('demands the whole remainder at once when the date has passed', async () => {
    const service = createService({
      goal: { ...relocation, targetDate: '2026-03-01' },
      contributed: { total: '1000000', inWindow: '0' },
    });

    const plan = await service.getPlan(GOAL_ID, WORKSPACE_ID, NOW);

    expect(plan.monthsLeft).toBe(0);
    expect(plan.requiredPerMonth).toBe(2000000);
  });

  // #1364: a date already behind us is never "on track", however roomy the budget.
  it('calls a goal past its date overdue', async () => {
    const service = createService({
      goal: { ...relocation, targetDate: '2026-03-01' },
      contributed: { total: '1000000', inWindow: '0' },
    });

    const plan = await service.getPlan(GOAL_ID, WORKSPACE_ID, NOW);

    expect(plan.status).toBe('overdue');
  });

  it('keeps the verdict on the target day itself', async () => {
    const service = createService({
      goal: { ...relocation, targetDate: '2026-05-08' },
      contributed: { total: '1000000', inWindow: '0' },
    });

    const plan = await service.getPlan(GOAL_ID, WORKSPACE_ID, NOW);

    expect(plan.status).not.toBe('overdue');
  });

  it("reads the history over the workspace's last three months", async () => {
    const calendar: string[] = [];
    await createService({ goal: relocation, window: calendar }).getPlan(
      GOAL_ID,
      WORKSPACE_ID,
      NOW,
    );
    expect(calendar).toEqual(['2026-02-01', '2026-05-01']);

    // Day 15: 8 May is in "April" (15 Apr – 14 May), so the three before it
    // run from 15 January to 14 April, and the window ends where April begins.
    const shifted: string[] = [];
    await createService({
      goal: relocation,
      window: shifted,
      payPeriod: { monthStart: { kind: 'day', day: 15 } },
    }).getPlan(GOAL_ID, WORKSPACE_ID, NOW);
    expect(shifted).toEqual(['2026-01-15', '2026-04-15']);
  });

  it('averages the pace over the completed history months', async () => {
    const service = createService({
      goal: relocation,
      contributed: { total: '1200000', inWindow: '900000' },
    });

    const plan = await service.getPlan(GOAL_ID, WORKSPACE_ID, NOW);

    expect(plan.pace).toEqual({ perMonth: 300000, monthsObserved: 3 });
    // 1.8M left at 300k a month is six months, so it lands in October — two
    // months ahead of the December target.
    expect(plan.forecast).toEqual({ month: '2026-10', monthsLate: 0 });
  });

  it('reports no pace for a goal younger than a complete month', async () => {
    const service = createService({
      goal: { ...relocation, createdAt: new Date(2026, 4, 2) },
      contributed: { total: '100000', inWindow: '0' },
    });

    const plan = await service.getPlan(GOAL_ID, WORKSPACE_ID, NOW);

    expect(plan.pace).toEqual({ perMonth: 0, monthsObserved: 0 });
    // Nothing observed yet, so there is no arrival date to name.
    expect(plan.forecast.month).toBeNull();
  });

  it('forecasts a late arrival when the pace is below what the date needs', async () => {
    const service = createService({
      goal: relocation,
      contributed: { total: '1200000', inWindow: '300000' },
    });

    const plan = await service.getPlan(GOAL_ID, WORKSPACE_ID, NOW);

    expect(plan.pace.perMonth).toBe(100000);
    // 18 months at 100k a month, against the 8 the target date allows.
    expect(plan.forecast).toEqual({ month: '2027-10', monthsLate: 10 });
  });

  it('measures free cash flow as income less every active budget', async () => {
    const service = createService({
      goal: relocation,
      contributed: { total: '1200000', inWindow: '0' },
      income: [{ currency: 'KZT', total: '2400000' }],
      budgets: [
        {
          limitAmount: '400000',
          currency: 'KZT',
          periodType: BudgetPeriodType.MONTHLY,
          startsOn: null,
          endsOn: null,
        },
        {
          limitAmount: '1200000',
          currency: 'KZT',
          periodType: BudgetPeriodType.QUARTERLY,
          startsOn: null,
          endsOn: null,
        },
      ],
    });

    const plan = await service.getPlan(GOAL_ID, WORKSPACE_ID, NOW);

    // 2.4M over three months is 800k a month; 400k monthly plus a 1.2M quarter
    // normalised to 400k is 800k committed.
    expect(plan.capacity).toEqual({ income: 800000, committed: 800000, free: 0 });
    expect(plan.status).toBe('not_feasible');
  });

  it('reads income from confirmed transactions only', async () => {
    const incomeClauses: string[] = [];
    const service = createService({
      goal: relocation,
      contributed: { total: '0', inWindow: '0' },
      income: [{ currency: 'KZT', total: '2400000' }],
      incomeClauses,
    });

    await service.getPlan(GOAL_ID, WORKSPACE_ID, NOW);

    expect(incomeClauses).toContain(flowsSql('t'));
  });

  it('ignores a budget whose window has closed', async () => {
    const service = createService({
      goal: relocation,
      contributed: { total: '1200000', inWindow: '0' },
      income: [{ currency: 'KZT', total: '2400000' }],
      budgets: [
        {
          limitAmount: '500000',
          currency: 'KZT',
          periodType: BudgetPeriodType.MONTHLY,
          startsOn: '2026-01-01',
          endsOn: '2026-03-31',
        },
      ],
    });

    const plan = await service.getPlan(GOAL_ID, WORKSPACE_ID, NOW);

    expect(plan.capacity.committed).toBe(0);
    expect(plan.capacity.free).toBe(800000);
  });

  it('calls the plan tight when the required amount eats most of the free cash', async () => {
    const service = createService({
      goal: { ...relocation, targetAmount: '1000000' },
      contributed: { total: '0', inWindow: '0' },
      income: [{ currency: 'KZT', total: '450000' }],
    });

    const plan = await service.getPlan(GOAL_ID, WORKSPACE_ID, NOW);

    // 125k a month required against 150k free: inside the budget, but only just.
    expect(plan.requiredPerMonth).toBe(125000);
    expect(plan.capacity.free).toBe(150000);
    expect(plan.status).toBe('tight');
  });

  it('has no verdict to give without a target date', async () => {
    const service = createService({
      goal: { ...relocation, targetDate: null },
      contributed: { total: '1000000', inWindow: '0' },
    });

    const plan = await service.getPlan(GOAL_ID, WORKSPACE_ID, NOW);

    expect(plan.monthsLeft).toBeNull();
    expect(plan.requiredPerMonth).toBeNull();
    expect(plan.gap).toBeNull();
    expect(plan.status).toBe('no_deadline');
  });

  it('surfaces an estimate that has outgrown the declared target', async () => {
    const service = createService({
      goal: relocation,
      contributed: { total: '0', inWindow: '0' },
      estimatedTotal: 3400000,
    });

    const plan = await service.getPlan(GOAL_ID, WORKSPACE_ID, NOW);

    expect(plan.target).toEqual({
      declared: 3000000,
      estimated: 3400000,
      unallocated: -400000,
    });
  });

  it('converts the goal into the workspace currency', async () => {
    const service = createService({
      goal: { ...relocation, currency: 'EUR', targetAmount: '10000' },
      contributed: { total: '2000', inWindow: '0' },
      workspaceCurrency: 'KZT',
      // A fixed rate is enough: what matters is that the conversion reaches the
      // target and the savings alike, so the remainder stays coherent.
      rate: 500,
    });

    const plan = await service.getPlan(GOAL_ID, WORKSPACE_ID, NOW);

    expect(plan.currency).toBe('KZT');
    expect(plan.saved).toBe(1000000);
    expect(plan.remaining).toBe(4000000);
  });

  it('reports a reached goal as reached rather than judging its feasibility', async () => {
    const service = createService({
      goal: relocation,
      contributed: { total: '3000000', inWindow: '0' },
    });

    const plan = await service.getPlan(GOAL_ID, WORKSPACE_ID, NOW);

    expect(plan.remaining).toBe(0);
    expect(plan.status).toBe('reached');
  });

  describe('a goal that follows an account', () => {
    it("reads the pace from the account's history, not from the goal's age", async () => {
      const window: string[] = [];
      const service = createService({
        // The goal was set up last week; the savings account is years old.
        goal: { ...relocation, createdAt: new Date(2026, 4, 1) },
        since: new Date(2024, 0, 1),
        contributed: { total: '1200000', inWindow: '450000' },
        window,
      });

      const plan = await service.getPlan(GOAL_ID, WORKSPACE_ID, NOW);

      expect(plan.saved).toBe(1200000);
      expect(plan.pace).toEqual({ perMonth: 150000, monthsObserved: 3 });
      // February 1st up to, not including, May 1st: the three complete months.
      expect(window).toEqual(['2026-02-01', '2026-05-01']);
    });

    it('averages a young account over the months it has existed', async () => {
      const service = createService({
        goal: relocation,
        since: new Date(2026, 2, 10),
        contributed: { total: '200000', inWindow: '200000' },
      });

      const plan = await service.getPlan(GOAL_ID, WORKSPACE_ID, NOW);

      // March and April: two months, so 100k each rather than a third of it.
      expect(plan.pace).toEqual({ perMonth: 100000, monthsObserved: 2 });
    });
  });
});

describe('GoalPlanService without a rate', () => {
  it("gives no estimate, rather than 0, for a goal in a currency with no rate", async () => {
    const plan = await createService({
      goal: { ...relocation, currency: 'ZZQ' },
      estimatedTotal: 500,
    }).getPlan(GOAL_ID, WORKSPACE_ID, NOW);

    expect(plan.target).toEqual({ declared: null, estimated: null, unallocated: null });
  });

  it('names the currencies of the unconverted rows, not the account’s own', async () => {
    const plan = await createService({
      goal: relocation,
      account: { status: 'no_rate', currency: 'KZT', unconvertedCurrencies: ['ZZQ'] },
    }).getPlan(GOAL_ID, WORKSPACE_ID, NOW);

    expect(plan.missing.map(gap => gap.currency)).toEqual(['ZZQ']);
  });
});
