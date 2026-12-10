import { withoutAwaitingBasis } from '@/modules/crypto/crypto-awaiting-rate';

/** A coin with a row waiting for a rate states no cost, though its booked purchases cover it. */
describe('withoutAwaitingBasis', () => {
  const basis = {
    avgCost: 1000,
    cost: 1000,
    unrealized: 200,
    unrealizedPercent: 20,
    realized: 50,
    basisIncomplete: false,
  };

  it('hides every cost figure of the waiting coin and leaves the others', () => {
    const [eth, btc] = withoutAwaitingBasis(
      [
        { asset: 'ETH', ...basis },
        { asset: 'BTC', ...basis },
      ],
      [{ ref: 'h|ETH|value|expense', asset: 'ETH', currency: 'NOK', day: '2025-02-01', side: null }],
    );

    expect(eth).toEqual({
      asset: 'ETH',
      avgCost: null,
      cost: null,
      unrealized: null,
      unrealizedPercent: null,
      realized: null,
      basisIncomplete: true,
    });
    expect(btc).toEqual({ asset: 'BTC', ...basis });
  });
});
