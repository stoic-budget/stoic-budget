import {
  habitOverview,
  lastDayOf,
  leftOutKey,
  overviewRange,
  shiftMonth,
} from '@/modules/habits/habit-overview.util';

const habit = { id: 'habit-1', name: 'Example Habit', icon: 'lucide:cigarette' };

describe('habit overview', () => {
  it('moves months across a year and finds the last day, leap years too', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2025-11', 3)).toBe('2026-02');
    expect(lastDayOf('2028-02')).toBe('2028-02-29');
    expect(overviewRange('2026-03')).toEqual({ from: '2025-03-01', to: '2026-03-31' });
  });

  it('sets this month against the average of the twelve before it, a quiet month as zero', () => {
    const [card] = habitOverview({
      habits: [habit],
      rows: [
        { tagId: 'habit-1', day: '2026-03-02', amount: 30 },
        { tagId: 'habit-1', day: '2026-03-09', amount: 12.5 },
        { tagId: 'habit-1', day: '2026-02-10', amount: 60 },
        // Twelve months back is in the average, but not on the chart.
        { tagId: 'habit-1', day: '2025-03-20', amount: 60 },
      ],
      lastDates: new Map([['habit-1', '2026-03-09']]),
      payees: new Map([['habit-1', [{ id: 'payee-1', name: 'Example Kiosk' }]]]),
      month: '2026-03',
      today: '2026-03-15',
      currency: 'USD',
    });
    expect(card.thisMonth).toBe(42.5);
    expect(card.averageMonth).toBe(10);
    expect(card.daysSince).toBe(6);
    expect(card.months).toHaveLength(12);
    expect(card.months[0]).toEqual({ month: '2025-04', amount: 0 });
    expect(card.months.at(-1)).toEqual({ month: '2026-03', amount: 42.5 });
    expect(card.payees).toEqual([{ id: 'payee-1', name: 'Example Kiosk' }]);
  });

  it('leaves a month unknown, and the average with it, when a row in it had no rate', () => {
    const [card] = habitOverview({
      habits: [habit],
      rows: [{ tagId: 'habit-1', day: '2026-03-02', amount: 30 }],
      leftOut: new Set([leftOutKey('habit-1', '2026-02-10')]),
      lastDates: new Map(),
      payees: new Map(),
      month: '2026-03',
      today: '2026-03-15',
      currency: 'USD',
    });

    expect(card.thisMonth).toBe(30);
    expect(card.months.find(entry => entry.month === '2026-02')?.amount).toBeNull();
    expect(card.averageMonth).toBeNull();
  });

  it('counts the days since to the end of a month that is over', () => {
    const [card] = habitOverview({
      habits: [habit],
      rows: [],
      lastDates: new Map([['habit-1', '2026-01-20']]),
      payees: new Map(),
      month: '2026-01',
      today: '2026-03-15',
      currency: 'USD',
    });
    expect(card.daysSince).toBe(11);
    expect(card.thisMonth).toBe(0);
  });

  it('keeps a three-decimal currency to the fils (#2108)', () => {
    const fils = 1.255;
    const [card] = habitOverview({
      habits: [habit],
      rows: [
        { tagId: 'habit-1', day: '2026-03-02', amount: fils },
        { tagId: 'habit-1', day: '2026-03-09', amount: 0.75 },
        { tagId: 'habit-1', day: '2026-02-10', amount: 1.25 },
      ],
      lastDates: new Map([['habit-1', '2026-03-09']]),
      payees: new Map(),
      month: '2026-03',
      today: '2026-03-15',
      currency: 'KWD',
    });
    expect(card.thisMonth).toBe(fils + 0.75);
    expect(card.months.at(-1)?.amount).toBe(fils + 0.75);
    // 1.25 over twelve months is 0.104166…: thousandths, not hundredths.
    expect(card.averageMonth).toBe(0.104);
  });

  it('says nothing about days since for a habit never bought', () => {
    const [card] = habitOverview({
      habits: [habit],
      rows: [],
      lastDates: new Map(),
      payees: new Map(),
      month: '2026-03',
      today: '2026-03-15',
      currency: 'USD',
    });
    expect(card).toMatchObject({ lastDate: null, daysSince: null, payees: [] });
  });
});
