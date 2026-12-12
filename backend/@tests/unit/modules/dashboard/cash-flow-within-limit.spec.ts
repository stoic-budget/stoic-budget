import { addWithinLimit } from '@/modules/dashboard/cash-flow-buckets';
import { loadDayConverter } from '@/modules/exchange-rates/day-converter';

describe('addWithinLimit', () => {
  it('leaves the day budgeted share unknown for an unknown part, keeping its spending', async () => {
    const day = '2026-10-03';
    const points = new Map([[day, { date: day, income: 0, expense: 70, budgeted: 0 }]]);
    const convert = await loadDayConverter(
      { getRateOrNull: vi.fn(async () => 1) } as never,
      'EUR',
      [],
      'ws-1',
    );

    addWithinLimit(
      points,
      [{ transactionId: 'tx-1', date: day, currency: 'EUR', amount: null, missing: ['XTS'] }],
      convert,
      'EUR',
    );

    expect(points.get(day)).toMatchObject({ expense: 70, budgeted: null });
  });
});
