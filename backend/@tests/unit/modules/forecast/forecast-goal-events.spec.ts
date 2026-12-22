import type { PayPeriodContext } from '@/contracts';
import { ForecastService } from '@/modules/forecast/forecast.service';
import { localMidnight, periodKeyAt } from '@/modules/pay-period/pay-period-dates';
import { monthlySetAside } from '@/modules/subscriptions/subscription-insights.util';

const TODAY = '2026-12-21';
const YEAR_AHEAD = '2027-12-20';

const goal = (over: Record<string, unknown> = {}) => ({
  id: 'goal-1',
  name: 'Example Trip',
  currency: 'EUR',
  targetDate: '2027-06-30',
  isReached: false,
  completedAt: null,
  remaining: 6000,
  account: null,
  ...over,
});

async function planned(
  over: Record<string, unknown> = {},
  { payPeriod, today = TODAY, until = YEAR_AHEAD, rate = 1, moved }: {
    payPeriod?: PayPeriodContext;
    today?: string;
    until?: string;
    rate?: number;
    /** What the goal moved by in the running month; left out when it did not move. */
    moved?: { amount: number | null; saved?: number };
  } = {},
): Promise<Array<[string, number]>> {
  const service = new ForecastService(
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {
      findAll: async (_workspaceId: string, month?: string) => {
        if (!month) return [goal(over)];
        // A month lists only the goals that moved in it, each with the sum.
        if (!moved || month !== periodKeyAt(payPeriod, localMidnight(today))) return [];
        const { amount, saved = amount } = moved;
        return [goal({ ...over, currentAmount: saved, contributedInMonth: amount })];
      },
    } as any,
    { getRateOrNull: async () => rate } as any,
    undefined,
    { contextFor: async () => payPeriod } as any,
  );
  const events = await service.goalEvents('ws-1', 'EUR', today, until);
  return events.map(event => [event.date, event.amount]);
}

const sum = (events: Array<[string, number]>) =>
  Math.round(events.reduce((total, [, amount]) => total + amount * 100, 0)) / 100;

describe('forecast goal contributions', () => {
  it('counts the running month, as the plan of the goal does, and adds up to what is left', async () => {
    const events = await planned();

    expect(events).toEqual([
      ['2026-12-21', -857.14],
      ['2027-01-01', -857.14],
      ['2027-02-01', -857.14],
      ['2027-03-01', -857.14],
      ['2027-04-01', -857.14],
      ['2027-05-01', -857.14],
      // The cents lost to rounding six times.
      ['2027-06-01', -857.16],
    ]);
    expect(sum(events)).toBe(-6000);
  });

  it("follows the workspace's own month: eight of them when it starts on the 25th", async () => {
    const events = await planned({}, { payPeriod: { monthStart: { kind: 'day', day: 25 } } });

    expect(events).toEqual([
      ['2026-12-21', -750],
      ['2026-12-25', -750],
      ['2027-01-25', -750],
      ['2027-02-25', -750],
      ['2027-03-25', -750],
      ['2027-04-25', -750],
      ['2027-05-25', -750],
      ['2027-06-25', -750],
    ]);
  });

  it('asks the rest now for a goal due later this month', async () => {
    expect(await planned({ targetDate: '2026-12-30', remaining: 400 })).toEqual([[TODAY, -400]]);
  });

  it('asks the rest now for a goal due today, and nothing once its day has passed', async () => {
    expect(await planned({ targetDate: TODAY, remaining: 400 })).toEqual([[TODAY, -400]]);
    expect(await planned({ targetDate: '2026-12-20', remaining: 400 })).toEqual([]);
  });

  it('asks once on the first day of a month', async () => {
    const events = await planned({ targetDate: '2027-02-28', remaining: 900 }, { today: '2026-12-01' });

    expect(events).toEqual([
      ['2026-12-01', -300],
      ['2027-01-01', -300],
      ['2027-02-01', -300],
    ]);
  });

  it('takes nothing more this month once its money is in, and the same sum later', async () => {
    const events = await planned({ remaining: 5142.86 }, { moved: { amount: 857.14 } });

    expect(events).toEqual([
      ['2027-01-01', -857.14],
      ['2027-02-01', -857.14],
      ['2027-03-01', -857.14],
      ['2027-04-01', -857.14],
      ['2027-05-01', -857.14],
      ['2027-06-01', -857.16],
    ]);
    expect(sum(events)).toBe(-5142.86);
  });

  it('takes the rest of this month when a part of it is in', async () => {
    const events = await planned({ remaining: 5600 }, { moved: { amount: 400 } });

    expect(events.slice(0, 2)).toEqual([
      [TODAY, -457.14],
      ['2027-01-01', -857.14],
    ]);
    expect(events).toHaveLength(7);
    expect(sum(events)).toBe(-5600);
  });

  it('spreads what is left over the later months when more than this month needed is in', async () => {
    const events = await planned({ remaining: 4000 }, { moved: { amount: 2000 } });

    expect(events).toEqual([
      ['2027-01-01', -666.67],
      ['2027-02-01', -666.67],
      ['2027-03-01', -666.67],
      ['2027-04-01', -666.67],
      ['2027-05-01', -666.67],
      ['2027-06-01', -666.65],
    ]);
    expect(sum(events)).toBe(-4000);
  });

  it('spreads money taken out this month over every month instead of asking it back today', async () => {
    const events = await planned({ remaining: 5500 }, { moved: { amount: -500, saved: 500 } });

    expect(events[0]).toEqual([TODAY, -785.71]);
    expect(events[1]).toEqual(['2027-01-01', -785.71]);
    expect(sum(events)).toBe(-5500);
  });

  it('counts what this month brought in only up to what the goal holds', async () => {
    // A followed account that climbed from -500 to 300: the goal holds 300, not 800.
    const events = await planned({ remaining: 5700 }, { moved: { amount: 800, saved: 300 } });

    expect(events[0]).toEqual([TODAY, -557.14]);
    expect(events[1]).toEqual(['2027-01-01', -857.14]);
    expect(sum(events)).toBe(-5700);
  });

  it('asks what is left in the last month, whatever that month already brought', async () => {
    const last = { targetDate: '2026-12-30', remaining: 250 };

    expect(await planned(last, { moved: { amount: 150 } })).toEqual([[TODAY, -250]]);
    expect(await planned({ ...last, remaining: 0 }, { moved: { amount: 400 } })).toEqual([]);
  });

  it('names what is left as the sum of the last month, not that plus what came in', async () => {
    const now = new Date(2026, 11, 21);
    const goals = new Map([['goal-1', { left: 20, paid: 100, targetDate: '2026-12-30' }]]);

    expect(
      monthlySetAside({ amount: 120, nextChargeDate: null, sinkingGoalId: 'goal-1' }, { now, goals }),
    ).toBe(20);
  });

  it.each([
    // 5.90 over four months is 1.475 each: the page names 1.48, and that is what gets paid.
    ['the sum the page names', 1.48, []],
    ['a cent less than it', 1.47, [[TODAY, -0.01]]],
  ])('reads %s as paid to the cent, and keeps the sum', async (_case, amount, now) => {
    const remaining = Math.round((5.9 - amount) * 100) / 100;
    const events = await planned({ targetDate: '2027-03-31', remaining }, { moved: { amount } });

    expect(events).toEqual([
      ...now,
      ['2027-01-01', -1.48],
      ['2027-02-01', -1.48],
      ['2027-03-01', -1.46],
    ]);
  });

  it("reads the workspace's own month for what is already in", async () => {
    const payPeriod = { monthStart: { kind: 'day', day: 25 } } as const;
    // The 26th is a day into the next month there, and still December on the calendar.
    const events = await planned(
      { remaining: 5142.86 },
      { payPeriod, today: '2026-12-26', moved: { amount: 857.14 } },
    );

    expect(events[0]).toEqual(['2027-01-25', -857.14]);
    expect(events).toHaveLength(6);
    expect(sum(events)).toBe(-5142.86);
  });

  it('never asks for more than is left when there is less than a cent a month', async () => {
    const events = await planned({ remaining: 0.05 });

    expect(events.every(([, amount]) => amount < 0)).toBe(true);
    expect(sum(events)).toBe(-0.05);
  });

  it('stops at the end of the projection', async () => {
    const events = await planned({ targetDate: '2036-12-31', remaining: 12100 });

    expect(events).toHaveLength(13);
    expect(events.at(-1)).toEqual(['2027-12-01', -100]);
  });

  it('converts what is left at the rate of today', async () => {
    const events = await planned({ currency: 'XTS', targetDate: '2027-01-31' }, { rate: 2 });

    expect(events).toEqual([
      [TODAY, -6000],
      ['2027-01-01', -6000],
    ]);
  });

  it.each([
    // 600 / 7 is 85.7142…: 85.71 is all of it that can be paid, though twice that is a cent short.
    ['USD', 600, 85.71, 2],
    // 100,005 / 7 is 14,286.4: a whole yen is the least there is.
    ['JPY', 100005, 14286, 0.5],
  ])('asks no change a payment in %s cannot make up', async (currency, target, amount, rate) => {
    const events = await planned(
      { currency, remaining: target - amount },
      { rate, moved: { amount } },
    );

    expect(events[0][0]).toBe('2027-01-01');
    expect(events).toHaveLength(6);
    expect(sum(events)).toBe(Math.round((target - amount) * rate * -100) / 100);
  });

  it('converts what this month brought in at the same rate', async () => {
    const events = await planned(
      { currency: 'XTS', targetDate: '2027-01-31', remaining: 5000 },
      { rate: 2, moved: { amount: 1000 } },
    );

    expect(events).toEqual([
      [TODAY, -4000],
      ['2027-01-01', -6000],
    ]);
  });

  it('asks a month what a savings fund linked to a subscription shows', async () => {
    const now = new Date(2026, 11, 21);
    for (const payPeriod of [undefined, { monthStart: { kind: 'day', day: 25 } } as const]) {
      const [[, first]] = await planned({}, { payPeriod });
      const setAside = monthlySetAside(
        { amount: 6000, nextChargeDate: null, sinkingGoalId: 'goal-1' },
        { now, payPeriod, goals: new Map([['goal-1', { left: 6000, paid: 0, targetDate: '2027-06-30' }]]) },
      );
      expect(-first).toBe(setAside);
    }
  });
});
