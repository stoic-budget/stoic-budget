import type { PayPeriodContext } from '@/contracts';
import { monthsTo } from '@/modules/payees/payee-flows';
import type { PayeeDayRow } from '@/modules/payees/payee-totals';
import { type PayeesPeriod, paymentsInRows } from '@/modules/payees/payees-overview-queries';

const row = (day: string, count: number, purchases: number): PayeeDayRow => ({
  payeeId: null,
  currency: 'EUR',
  day,
  count: String(count),
  purchases: String(purchases),
  amount: '10',
  lastSeen: day,
});

describe('the months of all time, counted from its own rows', () => {
  // Months start on the 15th: 2026-06 runs from 2026-06-15 to 2026-07-14.
  const context: PayPeriodContext = { monthStart: { kind: 'day', day: 15 } };
  const period: PayeesPeriod = { range: null, keys: monthsTo(new Date('2026-06-01')), context };
  const today = '2026-06-22';

  it('counts payments, not refunds, in the month each day falls in, up to today', () => {
    const counts = paymentsInRows(
      [
        row('2026-06-20', 3, 2), // two payments and a refund
        row('2026-06-10', 1, 1), // before the 15th: the month before
        row('2026-03-01', 1, 0), // a refund alone
        row(today, 2, 2),
        row('2026-06-25', 4, 4), // after today
      ],
      period,
      today,
    );

    expect(period.keys.slice(0, 5).map(key => [key, counts.get(key) ?? 0])).toEqual([
      ['2026-06', 4],
      ['2026-05', 1],
      ['2026-04', 0],
      ['2026-03', 0],
      ['2026-02', 0],
    ]);
  });
});
