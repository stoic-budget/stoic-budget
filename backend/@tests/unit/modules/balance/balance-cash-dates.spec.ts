import { statementCashSeries } from '@/modules/balance/balance-cash-series';
import { alignTransferLegs } from '@/modules/balance/balance-transfer-legs';

// A date column read raw comes back as local midnight of that day.
const rawDay = (day: number) => new Date(2026, 0, day);

describe('balance series dates east of UTC', () => {
  const zone = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = 'Europe/Berlin';
  });
  afterAll(() => {
    if (zone === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = zone;
    }
  });

  it('counts a statement closing balance from its own day', async () => {
    const query: Record<string, unknown> = {
      getRawMany: async () => [
        {
          bankName: 'ACME Bank',
          accountNumber: '1',
          currency: 'EUR',
          balanceEnd: '100.00',
          date: rawDay(31),
        },
      ],
    };
    for (const method of ['select', 'addSelect', 'where', 'andWhere', 'orderBy', 'addOrderBy']) {
      query[method] = () => query;
    }

    const series = await statementCashSeries(
      { createQueryBuilder: () => query } as never,
      { workspaceCurrency: async () => 'EUR' },
      'workspace-1',
      ['2026-01-30', '2026-01-31'],
    );

    expect(series.get('2026-01-30')?.get('EUR')).toBeUndefined();
    expect(series.get('2026-01-31')?.get('EUR')).toBe(100);
  });

  it('moves the second leg of a transfer to the day the money left', () => {
    const leg = (walletId: string, day: number, credit: string, debit: string) => ({
      pairId: 'pair-1',
      walletId,
      date: rawDay(day),
      currency: 'EUR',
      credit,
      debit,
    });

    const corrections = alignTransferLegs([
      leg('from', 10, '0', '50.00'),
      leg('to', 12, '50.00', '0'),
    ] as never);

    expect(corrections.map(item => item.date)).toEqual(['2026-01-10', '2026-01-12']);
  });
});
