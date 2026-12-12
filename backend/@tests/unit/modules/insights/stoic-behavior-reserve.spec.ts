import { StoicBehaviorService } from '@/modules/insights/stoic/stoic-behavior.service';

const held = vi.hoisted(() => ({ balances: [] as Array<{ currency: string; amount: string }> }));

// The accounts hold what `held.balances` says; the service converts each through its own callback.
vi.mock('@/modules/dashboard/opening-balance', () => ({
  spendableBalance: async (
    _transactions: unknown,
    _rates: unknown,
    _workspaceId: string,
    options: { convert: (amount: string, currency: string) => Promise<number> },
  ) => {
    let total = 0;
    for (const { amount, currency } of held.balances) {
      total += await options.convert(amount, currency);
    }
    return total;
  },
}));

const rates = {
  getRateOrNull: vi.fn(async (from: string, to: string) =>
    from === to ? 1 : from === 'USD' ? 0.5 : null,
  ),
};

const service = () => new StoicBehaviorService({} as any, {} as any, rates as any);

describe('StoicBehaviorService.reserve', () => {
  it('adds each currency at its rate', async () => {
    held.balances = [
      { currency: 'EUR', amount: '100' },
      { currency: 'USD', amount: '100' },
    ];

    expect(await service().reserve('ws-1', 'EUR')).toBe(150);
  });

  it('is unknown, not smaller, while money is in a currency with no rate', async () => {
    held.balances = [
      { currency: 'EUR', amount: '100' },
      { currency: 'XTS', amount: '100' },
    ];

    expect(await service().reserve('ws-1', 'EUR')).toBeNull();
  });

  it('lets an empty balance in such a currency stay out of it', async () => {
    held.balances = [
      { currency: 'EUR', amount: '100' },
      { currency: 'XTS', amount: '0' },
    ];

    expect(await service().reserve('ws-1', 'EUR')).toBe(100);
  });
});
