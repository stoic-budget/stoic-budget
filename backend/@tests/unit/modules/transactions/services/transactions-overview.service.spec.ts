import { TransactionsOverviewService } from '@/modules/transactions/services/transactions-overview.service';

const group = (currency: string, total: string) => ({
  type: 'expense' as 'expense' | 'income',
  transfer: false,
  categoryId: 'food',
  categoryName: 'Food',
  walletId: null,
  pairWalletId: null,
  party: 'ACME Store',
  currency,
  day: '2026-10-03',
  spending: true,
  total,
  net: total,
});

/** The service with its three reads answered from memory; EUR is the workspace, XTS has no rate. */
function serviceWith(groups: ReturnType<typeof group>[]) {
  const rates = {
    getRateOrNull: vi.fn(async (from: string) => (from === 'XTS' ? null : 1)),
    workspaceCurrency: vi.fn(async () => 'KZT'),
  };
  const service = new TransactionsOverviewService(
    {} as any,
    {} as any,
    rates as any,
    { findOne: vi.fn(async () => null) } as any,
  );
  vi.spyOn(service as any, 'flowGroups').mockResolvedValue(groups);
  vi.spyOn(service as any, 'monthCounts').mockResolvedValue([]);
  vi.spyOn(service as any, 'walletNames').mockResolvedValue(new Map());
  return service;
}

const filters = { convertTo: 'EUR', owner: { kind: 'all' } } as any;

describe('TransactionsOverviewService.getOverview', () => {
  it('names a currency with no rate on the day and leaves its rows out of the slices', async () => {
    const overview = await serviceWith([group('EUR', '40'), group('XTS', '500')]).getOverview(
      'ws-1',
      filters,
      null,
    );

    expect(overview.missing).toEqual([{ currency: 'XTS', firstDay: '2026-10-03' }]);
    // No rate, no slices: 40 alone would read as everything.
    expect(overview.categories.map(slice => slice.value)).toEqual([]);
    expect(overview.income).toBeNull();
    expect(overview.netRefunds).toEqual([]);
  });

  it('draws spending only in the categories pie, never income beside it', async () => {
    const salary = {
      ...group('EUR', '1500'),
      type: 'income' as const,
      spending: false,
      categoryId: 'other-income',
      categoryName: 'Other income',
    };
    const overview = await serviceWith([salary, group('EUR', '15')]).getOverview(
      'ws-1',
      filters,
      null,
    );

    expect(overview.categories).toEqual([{ key: 'food', name: 'Food', value: 15 }]);
    // Left out of the pie, named beside it.
    expect(overview.income).toBe(1500);
    // Money still came in from somewhere: the movement pies keep it.
    expect(overview.sources.reduce((sum, slice) => sum + slice.value, 0)).toBe(1515);
  });

  describe('a refund larger than what its category spent', () => {
    // Clothing: nothing bought this month, 30 back for last month's jacket.
    const refund = {
      ...group('EUR', '30'),
      type: 'income' as const,
      categoryId: 'clothing',
      categoryName: 'Clothing',
      net: '-30',
    };

    it('keeps it out of the pie and names it apart, beside the spending', async () => {
      const overview = await serviceWith([group('EUR', '100'), refund]).getOverview(
        'ws-1',
        filters,
        null,
      );

      expect(overview.categories).toEqual([{ key: 'food', name: 'Food', value: 100 }]);
      expect(overview.netRefunds).toEqual([{ key: 'clothing', name: 'Clothing', value: 30 }]);
      expect(overview.income).toBe(0);
    });

    it('names it when it is the only spending-side row of the period', async () => {
      const overview = await serviceWith([refund]).getOverview('ws-1', filters, null);

      expect(overview.categories).toEqual([]);
      expect(overview.netRefunds).toEqual([{ key: 'clothing', name: 'Clothing', value: 30 }]);
    });
  });

  it('shown in KWD, keeps the fils, a slice under half a cent and a refund in fils (#2162)', async () => {
    const tiny = { ...group('KWD', '0.004'), categoryId: 'fees', categoryName: 'Fees' };
    const refund = {
      ...group('KWD', '0.006'),
      type: 'income' as const,
      categoryId: 'clothing',
      categoryName: 'Clothing',
      net: '-0.006',
    };
    const overview = await serviceWith([
      group('KWD', '1.005'),
      group('KWD', '2.671'),
      tiny,
      refund,
    ]).getOverview('ws-1', { ...filters, convertTo: 'KWD' }, null);

    expect(overview.categories).toEqual([
      { key: 'food', name: 'Food', value: 3.676 },
      { key: 'fees', name: 'Fees', value: 0.004 },
    ]);
    expect(overview.netRefunds).toEqual([{ key: 'clothing', name: 'Clothing', value: 0.006 }]);
  });

  it('has nothing missing when every row converts', async () => {
    const overview = await serviceWith([group('EUR', '40')]).getOverview('ws-1', filters, null);

    expect(overview.missing).toEqual([]);
  });

  it('shows figures in the workspace currency when none is asked for, not the installation default', async () => {
    const before = process.env.DEFAULT_CURRENCY;
    process.env.DEFAULT_CURRENCY = 'JPY';
    try {
      const overview = await serviceWith([group('KZT', '40')]).getOverview(
        'ws-1',
        { owner: { kind: 'all' } } as any,
        null,
      );

      expect(overview.currency).toBe('KZT');
    } finally {
      if (before === undefined) delete process.env.DEFAULT_CURRENCY;
      else process.env.DEFAULT_CURRENCY = before;
    }
  });
});
