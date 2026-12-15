import type { GoalPlanResponse } from '@/contracts';
import { type GoalPaceEvidence, goalPaceVerdict, isRemote, isWorse } from '@/modules/goals/goal-pace';

const HISTORY_MONTHS = 3;

type Overrides = Partial<Omit<GoalPlanResponse, 'pace' | 'forecast'>> & {
  pace?: Partial<GoalPlanResponse['pace']>;
  monthsLate?: number | null;
};

/** 1200 left and 6 months to go: 200 a month needed, 100 a month put aside. */
const plan = ({ pace, monthsLate = 6, ...rest }: Overrides = {}) =>
  ({
    status: 'on_track',
    remaining: 1200,
    monthsLeft: 6,
    requiredPerMonth: 200,
    pace: { perMonth: 100, monthsObserved: 3, ...pace },
    forecast: { month: '2027-04', monthsLate },
    ...rest,
  }) as GoalPlanResponse;

const solid: GoalPaceEvidence = {
  incomeMonths: 3,
  fullMonths: 3,
  movedThisMonth: 0,
  hasRecentData: true,
};

const verdict = (overrides: Overrides = {}, evidence: Partial<GoalPaceEvidence> = {}) =>
  goalPaceVerdict(plan(overrides), { ...solid, ...evidence }, HISTORY_MONTHS);

describe('goalPaceVerdict', () => {
  it('names each way of missing the date', () => {
    expect(verdict()).toBe('behind');
    expect(verdict({ pace: { perMonth: 0 }, monthsLate: null })).toBe('stalled');
    expect(verdict({ status: 'not_feasible' })).toBe('not_feasible');
    expect(verdict({ status: 'overdue' })).toBe('overdue');
  });

  it('has nothing to say about a goal that is reached, undated or on schedule', () => {
    expect(verdict({ status: 'reached' })).toBe('fine');
    expect(verdict({ status: 'no_deadline' })).toBe('fine');
    expect(verdict({ pace: { perMonth: 200 }, monthsLate: 0 })).toBe('fine');
  });

  it('calls a goal that only lost money stalled, not behind', () => {
    expect(verdict({ pace: { perMonth: -50 }, monthsLate: null })).toBe('stalled');
  });

  it('believes the money put aside over what the budgets leave free', () => {
    expect(verdict({ status: 'not_feasible', pace: { perMonth: 200 }, monthsLate: 0 })).toBe('fine');
  });

  it('does not call a goal impossible while a month of income is missing', () => {
    expect(verdict({ status: 'not_feasible' }, { incomeMonths: 2 })).toBe('behind');
    expect(
      verdict({ status: 'not_feasible', pace: { perMonth: 0 }, monthsLate: null }, { incomeMonths: 0 }),
    ).toBe('stalled');
  });

  it('waits for a whole month of a new goal', () => {
    expect(verdict({ pace: { monthsObserved: 1 } }, { fullMonths: 0 })).toBe('unknown');
  });

  it('does not hold the month a goal was made in against it', () => {
    // 200 in its one whole month, averaged over two: the plan says 100.
    expect(verdict({ pace: { monthsObserved: 2 } }, { fullMonths: 1 })).toBe('fine');
    expect(verdict({ pace: { perMonth: 50, monthsObserved: 2 } }, { fullMonths: 1 })).toBe('behind');
  });

  it('does not call a goal stalled once money came in this month, or when that cannot be told', () => {
    const still = { pace: { perMonth: 0 }, monthsLate: null };
    expect(verdict(still, { movedThisMonth: 50 })).toBe('restarted');
    expect(verdict(still, { movedThisMonth: null })).toBe('unknown');
    expect(verdict(still, { movedThisMonth: -50 })).toBe('stalled');
  });

  // 600 left, 100 a month, 6 months: fits only while this month is counted as still to come.
  it('does not call a goal on schedule when this month is already paid in and it only just fits', () => {
    const justFits = { remaining: 600, monthsLate: 0 };
    expect(verdict(justFits)).toBe('fine');
    expect(verdict(justFits, { movedThisMonth: 100 })).toBe('unknown');
    expect(verdict({ remaining: 500, monthsLate: 0 }, { movedThisMonth: 100 })).toBe('fine');
  });

  it('says nothing from old statements or without a rate', () => {
    expect(verdict({}, { hasRecentData: false })).toBe('unknown');
    expect(verdict({ status: 'unknown', remaining: null, pace: { perMonth: null } })).toBe('unknown');
  });
});

describe('isWorse', () => {
  const told = { problem: 'behind', forecastMonth: '2027-04' } as const;

  it('is news when the problem is graver or the arrival later', () => {
    expect(isWorse(null, told)).toBe(true);
    expect(isWorse(told, { problem: 'not_feasible', forecastMonth: '2027-04' })).toBe(true);
    expect(isWorse(told, { ...told, forecastMonth: '2027-06' })).toBe(true);
    expect(isWorse({ ...told, forecastMonth: '2027-11' }, { ...told, forecastMonth: '2028-01' })).toBe(true);
  });

  it('is not news when nothing got worse', () => {
    expect(isWorse(told, told)).toBe(false);
    expect(isWorse(told, { ...told, forecastMonth: '2027-03' })).toBe(false);
    // The month a steady saver's forecast moves by between a contribution and the 1st.
    expect(isWorse(told, { ...told, forecastMonth: '2027-05' })).toBe(false);
    expect(isWorse({ problem: 'stalled', forecastMonth: null }, told)).toBe(false);
    const stalled = { problem: 'stalled', forecastMonth: null } as const;
    expect(isWorse(stalled, stalled)).toBe(false);
  });
});

it('calls an arrival more than a hundred years late remote', () => {
  expect(isRemote(plan({ monthsLate: 1200 }))).toBe(false);
  expect(isRemote(plan({ monthsLate: 1201 }))).toBe(true);
  expect(isRemote(plan({ monthsLate: null }))).toBe(false);
});
