import { holdingGain } from '@/modules/crypto/crypto-holding-gain';
import { computeBasis } from '@/modules/crypto/crypto-lots';

/** #692: the issue's wallet, 10 ETH bought at 1,500 in 2023 and 0.1 ETH at 3,000 a month ago. */
const PRICE_NOW = 3000;
const OLD_PURCHASE = { asset: 'ETH', date: '2023-05-10', direction: 'in' as const, amount: 10, value: 15_000 };
const RECENT_PURCHASE = { asset: 'ETH', date: '2026-11-01', direction: 'in' as const, amount: 0.1, value: 300 };
const BALANCE = 10.1;
const VALUE = BALANCE * PRICE_NOW;

describe('holdingGain', () => {
  it('measures the whole balance when the lots cover it', () => {
    const basis = computeBasis([OLD_PURCHASE, RECENT_PURCHASE]).get('ETH');

    expect(holdingGain(basis, BALANCE, VALUE)).toMatchObject({
      cost: 15_300,
      unrealized: 15_000,
      basisIncomplete: false,
    });
  });

  it('does not price coins no lot covers at the known lots\' average', () => {
    // The old purchase had no price, so only the recent lot is on record. Before,
    // 3,000 x 10.1 = 30,300 was the cost and the gain read as zero, with no note.
    const basis = computeBasis([RECENT_PURCHASE]).get('ETH');

    expect(holdingGain(basis, BALANCE, VALUE)).toMatchObject({
      avgCost: PRICE_NOW,
      cost: null,
      unrealized: null,
      unrealizedPercent: null,
      basisIncomplete: true,
    });
  });

  it('ignores a shortfall that is only float noise or a stray fee', () => {
    const basis = computeBasis([OLD_PURCHASE, RECENT_PURCHASE]).get('ETH');

    expect(holdingGain(basis, BALANCE + 0.0001, VALUE).basisIncomplete).toBe(false);
  });

  it('says the basis is incomplete for coins with no lot at all', () => {
    expect(holdingGain(undefined, BALANCE, VALUE)).toMatchObject({
      cost: null,
      basisIncomplete: true,
    });
  });
});
