/**
 * The page's income and expense while imported rows wait for their coin or its price:
 * unknown on that side, and the coin named, never a smaller figure that reads as whole.
 */
import type { AwaitingCoinRow } from '../../../../src/modules/crypto/crypto-awaiting-coin';
import { awaitingRows, withAwaitingFlows } from '../../../../src/modules/crypto/crypto-awaiting-rate';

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
    expect(withAwaitingFlows(summary, { rate: [], coin: [], choose: [] }, window)).toEqual(summary);
  });

  it('makes the side unknown and names the coin a row waits for', () => {
    const result = withAwaitingFlows(summary, { rate: [], coin: [row({})], choose: ['TON'] }, window);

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
        choose: ['TON'],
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
      { rate: [], coin: [row({ day: '2026-10-01' }), row({ side: null })], choose: [] },
      window,
    );

    expect(result).toEqual(summary);
  });

  it('says "no price yet", not "choose the coin", for a row CoinGecko only did not answer for', () => {
    // No coin id because the top 250 could not be read; the ticker is not one to choose.
    const result = withAwaitingFlows(
      summary,
      { rate: [], coin: [row({ asset: 'BNB' })], choose: [] },
      window,
    );

    expect(result.flowsWaiting?.income).toEqual([{ asset: 'BNB', waitsFor: 'price' }]);
    expect(result).not.toHaveProperty('awaitingCoin');
  });

  it('lists the coins to choose even when their rows are outside the window', () => {
    // TON airdropped and sent away in October: no balance, nothing in this window, still unbooked.
    const result = withAwaitingFlows(
      summary,
      { rate: [], coin: [row({ day: '2026-10-01' })], choose: ['TON'] },
      window,
    );

    expect(result).toEqual({ ...summary, awaitingCoin: ['TON'] });
  });
});

describe('awaitingRows', () => {
  const wallets = (coin: AwaitingCoinRow[]) =>
    ({ find: vi.fn(async () => [{ id: 'w1', awaitingRate: null, awaitingCoin: coin }]) }) as never;

  it('asks which waiting tickers no coin is known for, and keeps only those to choose', async () => {
    const resolve = vi.fn(async () => ({
      ids: { QQZ: 'qqz-coin' },
      unknown: ['ZZQ', 'TON'],
      pending: ['BNB'],
      matched: [],
    }));
    const rows = [
      row({ asset: 'TON' }),
      row({ asset: 'ZZQ' }),
      row({ asset: 'BNB' }),
      row({ asset: 'QQZ' }),
      row({ asset: 'XRP', coinId: 'ripple' }),
    ];

    const awaiting = await awaitingRows(wallets(rows), 'ws-1', { resolve });

    // A row that already has its coin is not asked about again.
    expect(resolve).toHaveBeenCalledWith('ws-1', ['TON', 'ZZQ', 'BNB', 'QQZ']);
    expect(awaiting.choose).toEqual(['TON', 'ZZQ']);
    expect(awaiting.coin).toHaveLength(5);
  });

  it('asks nothing when every waiting row has its coin', async () => {
    const resolve = vi.fn();

    const awaiting = await awaitingRows(wallets([row({ coinId: 'ripple' })]), 'ws-1', { resolve });

    expect(resolve).not.toHaveBeenCalled();
    expect(awaiting.choose).toEqual([]);
  });
});
