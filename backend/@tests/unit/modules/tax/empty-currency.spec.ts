import { TaxPackService } from '@/modules/tax-pack/tax-pack.service';
import { TaxReserveService } from '@/modules/tax/tax-reserve.service';

// A row with no currency is in the workspace's; a workspace with none readable falls to the
// installation default, never to a fixed euro.
describe('a money figure with no currency in the tax code', () => {
  let before: string | undefined;
  beforeEach(() => {
    before = process.env.DEFAULT_CURRENCY;
    process.env.DEFAULT_CURRENCY = 'JPY';
  });
  afterEach(() => {
    if (before === undefined) delete process.env.DEFAULT_CURRENCY;
    else process.env.DEFAULT_CURRENCY = before;
  });

  it('in the tax reserve is the installation default only when the workspace has no currency', async () => {
    const rows = (): unknown =>
      new Proxy(
        {},
        {
          get: (_t, key) =>
            key === 'getMany'
              ? async () => []
              : key === 'getRawOne'
                ? async () => ({ first: null })
                : () => rows(),
        },
      );
    const reserveFor = (currency: string | null) =>
      new TaxReserveService(
        { createQueryBuilder: () => rows() } as never,
        { findOne: async () => ({ currency, vatStatus: 'registered', taxJurisdiction: { id: 'j' } }) } as never,
        { find: async () => [] } as never,
        {
          computeTotals: async () => ({
            currency: 'KZT',
            outputTax: 0,
            inputTax: 0,
            netPayable: 0,
            missingRates: [],
          }),
        } as never,
        { getReserveSettings: async () => ({ percent: null, paymentsCategoryId: null }), reserveSetUpOn: async () => null } as never,
        { getRateOrNull: async () => 1 } as never,
      );
    const at = new Date('2026-12-08T10:00:00Z');

    expect((await reserveFor('kzt').getReserve('ws-1', at)).currency).toBe('KZT');
    expect((await reserveFor(null).getReserve('ws-1', at)).currency).toBe('JPY');
  });

  it('in the tax pack is the installation default only when the workspace has no currency', async () => {
    const service = Object.create(TaxPackService.prototype) as {
      exchangeRatesService: unknown;
      workspaceCurrency(id: string): Promise<string>;
    };
    const currencyOf = (currency: string | null) => {
      service.exchangeRatesService = { workspaceCurrency: async () => currency };
      return service.workspaceCurrency('ws-1');
    };

    await expect(currencyOf('KZT')).resolves.toBe('KZT');
    await expect(currencyOf(null)).resolves.toBe('JPY');
  });
});
