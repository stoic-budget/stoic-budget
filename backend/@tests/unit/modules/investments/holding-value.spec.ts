import { holdingView } from '@/modules/investments/holding-value';

const holding = (overrides: Record<string, unknown> = {}) =>
  ({
    id: 'holding-1',
    workspaceId: 'ws-1',
    accountId: 'account-1',
    symbol: 'ACMB',
    name: 'Example Fund',
    assetClass: 'stock',
    quantity: '2',
    price: '100',
    priceCurrency: 'USD',
    priceSource: 'manual',
    pricedAt: null,
    ...overrides,
  }) as never;

const ratesOf = (rate: number | null) => ({ getRateOrNull: vi.fn(async () => rate) });

describe('holdingView', () => {
  it('values the holding at the known rate and does not flag it', async () => {
    const view = await holdingView(holding(), 'EUR', ratesOf(0.5), false);
    expect(view.value).toBe(100);
    expect(view.noRate).toBe(false);
  });

  it('flags a holding with no rate instead of letting its 0 pass for a value (#1218)', async () => {
    const view = await holdingView(holding(), 'EUR', ratesOf(null), false);
    expect(view.noRate).toBe(true);
    expect(view.value).toBe(0);
  });

  it('does not flag a holding worth nothing at a known rate', async () => {
    const view = await holdingView(holding({ price: '0' }), 'EUR', ratesOf(null), false);
    expect(view.noRate).toBe(false);
  });
});
