import {
  type GoalPaceEvidence,
  type GoalPlan,
  goalPaceVerdict,
  isRemote,
  isWorse,
  monthsToSave,
  paceState,
} from '@/modules/goals/goal-pace';

const HISTORY_MONTHS = 3;

type Overrides = Partial<Omit<GoalPlan, 'pace' | 'forecast'>> & {
  pace?: Partial<GoalPlan['pace']>;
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
  }) as GoalPlan;

const solid: GoalPaceEvidence = {
  incomeMonths: 3,
  fullMonths: 3,
  movedThisMonth: 0,
  hasRecentData: true,
  rounding: { target: 1500, unit: 0.01, months: 12 },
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

describe('monthsToSave', () => {
  const cents = { target: 1000, unit: 0.01, months: 12 };

  it('forgives only what the payments made could have rounded away', () => {
    // 9895 of 10000 came as one sum four months ago; at 20 a month five payments leave 5 missing.
    expect(monthsToSave(105, 20, { target: 10_000, unit: 0.01, months: 4 })).toBe(6);
  });

  it('counts whole months, the last one partly used', () => {
    expect(monthsToSave(900, 100, cents)).toBe(9);
    expect(monthsToSave(901, 100, cents)).toBe(10);
    expect(monthsToSave(0, 100, cents)).toBe(0);
    expect(monthsToSave(0.5, 100, cents)).toBe(1);
    expect(monthsToSave(900, 0, cents)).toBeNull();
    // A pace of cents is not forgiven its whole goal.
    expect(monthsToSave(1000, 0.01, cents)).toBeGreaterThan(99_000);
  });

  it('forgives a KWD pace only the fils it was rounded by (#2157)', () => {
    const fils = { target: 20, unit: 0.001, months: 4, step: 0.001 };
    // Ten payments of 1.000 leave 60 fils of 10.060: an eleventh month.
    expect(monthsToSave(10.06, 1, fils)).toBe(11);
    // Paying the 1.006 the plan asks, ten months are enough.
    expect(monthsToSave(10.06, 1.006, fils)).toBe(10);
    // A pace rounded to cents is forgiven half a cent a payment, as before.
    expect(monthsToSave(10.06, 1, { target: 20, unit: 0.001, months: 4 })).toBe(10);
  });

  it('adds no month for a EUR goal paid as a KWD plan asks, rounded twice (#2157)', () => {
    const fils = (value: number) => Math.round(value * 1000) / 1000;
    const cents = (value: number) => Math.round(value * 100) / 100;
    // KWD per EUR, KWD left at the start, months to go: large goals, where the fils add up.
    for (const [rate, start, months] of [
      [0.3531, 11_609.998, 32],
      [0.3179, 12_107.719, 19],
      [0.3484, 6_797.496, 9],
    ]) {
      const asked = fils(start / months);
      const paid = cents(asked / rate) * rate;
      for (let month = 1; month < months; month++) {
        const left = fils(start - paid * month);
        const rounding = { target: start, unit: 0.01 * rate, months: month + 1, step: 0.001 };
        const needed = monthsToSave(left, fils(paid), { ...rounding, converted: true });
        expect(needed).toBeLessThanOrEqual(months - month);
      }
    }
  });

  // In the plan's currency: a goal in dollars is worth `rate` times as much there.
  it.each([
    ['USD over a year', 1000, 12, 0.01, 1],
    ['USD over twenty years', 5000, 240, 0.01, 1],
    ['a small USD goal', 300, 36, 0.01, 1],
    ['JPY, which has no cents', 1_000_000, 12, 1, 1],
    ['USD in a KZT workspace', 1000, 12, 0.01, 520],
    ['JPY in a USD workspace', 1_000_000, 36, 1, 0.0065],
  ])('adds no month for paying the rounded amount: %s', (_, target, months, unit, rate) => {
    const payment = Math.round(target / months / unit) * unit;
    const pace = Math.round(payment * rate * 100) / 100;
    const rounding = { target: target * rate, unit: unit * rate };
    for (let paid = 0; paid < months; paid++) {
      const left = (target - payment * paid) * rate;
      expect(monthsToSave(left, pace, { ...rounding, months: paid + 1 })).toBe(months - paid);
    }
  });
});

it('calls an arrival more than a hundred years late remote', () => {
  expect(isRemote(plan({ monthsLate: 1200 }))).toBe(false);
  expect(isRemote(plan({ monthsLate: 1201 }))).toBe(true);
  expect(isRemote(plan({ monthsLate: null }))).toBe(false);
});

it('takes a goal that slips out of sight as worse, and only once', () => {
  const dated = paceState('behind', plan());
  const remote = paceState('behind', plan({ monthsLate: 1694 }));
  expect(isWorse(dated, remote)).toBe(true);
  expect(isWorse(remote, remote)).toBe(false);
  expect(isWorse(remote, dated)).toBe(false);
});
