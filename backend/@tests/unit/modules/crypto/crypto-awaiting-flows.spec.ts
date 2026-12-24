/**
 * The page's income and expense while imported rows wait for their coin or its price:
 * unknown on that side, and the coin named, never a smaller figure that reads as whole.
 */
import type { AwaitingCoinRow } from '../../../../src/modules/crypto/crypto-awaiting-coin';
import { withAwaitingFlows } from '../../../../src/modules/crypto/crypto-awaiting-rate';

const window = { since: '2026-11-24', until: null };
const summary = { income: 120, expense: 40 };

const row = (over: Partial<AwaitingCoinRow>): AwaitingCoinRow => ({
  ref: `hash-${Math.random()}|TON|value|income`,
  asset: 'TON',
  day: '2026-12-10',
  side: 'income',
  entry: {} as AwaitingCoinRow['entry'],
  ...over,
});

describe('withAwaitingFlows and rows waiting for a coin', () => {
  it('leaves the figures alone when nothing waits', () => {
    expect(withAwaitingFlows(summary, { rate: [], coin: [] }, window)).toEqual(summary);
  });

  it('makes the side unknown and names the coin a row waits for', () => {
    const result = withAwaitingFlows(summary, { rate: [], coin: [row({})] }, window);

    expect(result).toMatchObject({
      income: null,
      expense: 40,
      flowsWaiting: { income: [{ asset: 'TON', waitsFor: 'coin' }], expense: [] },
    });
    // Not a missing exchange rate: nothing offers to set one.
    expect(result).not.toHaveProperty('missingRates');
  });

  it('tells a row waiting for the price of a known coin from one waiting for the choice', () => {
    const result = withAwaitingFlows(
      summary,
      {
        rate: [],
        coin: [
          row({ asset: 'ZZQ', side: 'expense', coinId: 'zzq-coin-one' }),
          row({ asset: 'TON', side: 'expense' }),
          row({ asset: 'TON', side: 'expense', coinId: 'renamed-coin-one' }),
        ],
      },
      window,
    );

    expect(result.flowsWaiting?.expense).toEqual([
      { asset: 'TON', waitsFor: 'coin' },
      { asset: 'ZZQ', waitsFor: 'price' },
    ]);
    expect(result.expense).toBeNull();
    expect(result.income).toBe(120);
  });

  it('ignores rows outside the window and moves that are neither income nor spending', () => {
    const result = withAwaitingFlows(
      summary,
      { rate: [], coin: [row({ day: '2026-10-01' }), row({ side: null })] },
      window,
    );

    expect(result).toEqual(summary);
  });
});
