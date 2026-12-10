import { HoldingHistoryService } from '@/modules/investments/holding-history.service';

const holding = {
  id: 'h-1',
  accountId: 'a-1',
  symbol: 'ACME.US',
  price: 0,
  priceCurrency: 'XTS',
  quantity: 2,
};
const trade = {
  holdingId: 'h-1',
  kind: 'buy',
  tradeDate: '2026-03-02',
  quantity: '2',
  price: '10',
  fee: '0',
  currency: 'EUR',
};

function createService() {
  return new HoldingHistoryService(
    { findOne: vi.fn(async () => holding), find: vi.fn(async () => [holding]) } as never,
    { find: vi.fn(async () => [trade]) } as never,
    {
      ensureBackfilled: vi.fn(async () => undefined),
      closesFor: vi.fn(
        async () =>
          new Map([
            ['ACME.US', [{ date: '2026-03-02', close: 12, currency: 'XTS', source: 'auto' }]],
          ]),
      ),
      healthFor: vi.fn(async () => new Map()),
    } as never,
    { basisMethod: vi.fn(async () => 'fifo') } as never,
    { getRateCurve: vi.fn(async () => []) } as never,
  );
}

describe('HoldingHistoryService with no rate', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-03-04T12:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('names the currency its empty points lack a rate for', async () => {
    const history = await createService().history('ws', 'h-1');

    expect(history.points[0].value).toBeNull();
    expect(history.missingRates).toEqual(['XTS']);
  });

  it('reports the same currency to whoever values an account with it', async () => {
    const valuer = await createService().accountValuer('ws', ['a-1'], 'EUR', ['2026-03-03']);

    expect(valuer('a-1', '2026-03-03')).toBeNull();
    expect(valuer.missing()).toEqual([{ currency: 'XTS', firstDay: '2026-03-03' }]);
  });
});
