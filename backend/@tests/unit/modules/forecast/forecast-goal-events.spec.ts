import type { PayPeriodContext } from '@/contracts';
import { ForecastService } from '@/modules/forecast/forecast.service';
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
  { payPeriod, today = TODAY, until = YEAR_AHEAD, rate = 1 }: {
    payPeriod?: PayPeriodContext;
    today?: string;
    until?: string;
    rate?: number;
  } = {},
): Promise<Array<[string, number]>> {
  const service = new ForecastService(
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    { findAll: async () => [goal(over)] } as any,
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

  it('asks only for what is left when the money of this month is already in', async () => {
    const events = await planned({ remaining: 5142.86 });

    expect(events[0]).toEqual([TODAY, -734.69]);
    expect(events).toHaveLength(7);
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

  it('asks a month what a savings fund linked to a subscription shows', async () => {
    const now = new Date(2026, 11, 21);
    for (const payPeriod of [undefined, { monthStart: { kind: 'day', day: 25 } } as const]) {
      const [[, first]] = await planned({}, { payPeriod });
      const setAside = monthlySetAside(
        { amount: 6000, nextChargeDate: null, sinkingGoalId: 'goal-1' },
        { now, payPeriod, goals: new Map([['goal-1', { left: 6000, targetDate: '2027-06-30' }]]) },
      );
      expect(-first).toBe(setAside);
    }
  });
});
