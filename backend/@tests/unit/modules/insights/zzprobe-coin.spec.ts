import { coinConcentrationAdvice } from '../../../../src/modules/insights/analyzers/coin-concentration';

const NOW = new Date('2026-12-24T12:00:00Z');
const run = async (assetsTotal: number, crypto: number, holdings: Array<{ asset: string; value: number | null; priceAsOf?: string }>) => {
  const service = { getHoldings: async () => ({ currency: 'EUR', holdings, unpriced: [] }) } as any;
  const netWorth = { currency: 'EUR', assetsTotal, byAssetClass: [{ key: 'crypto', amount: crypto, percent: 0 }] } as any;
  return coinConcentrationAdvice(service, netWorth, 'ws-1', NOW);
};

describe('zz-probe coin concentration', () => {
  it('percent shown for a whole-percent share', async () => {
    const wrong: string[] = [];
    for (let pct = 50; pct <= 100; pct++) {
      const card = await run(10_000, pct * 100, [{ asset: 'BTC', value: pct * 100 }]);
      const shown = card?.messageParams.percent;
      if (shown !== pct) wrong.push(`${pct}% -> ${shown}`);
    }
    // also cent amounts
    const c = await run(1234.5, 715.0, [{ asset: 'BTC', value: 715.0 }]);
    console.log('PROBE whole-percent mismatches:', JSON.stringify(wrong), 'title param for 58%:', (await run(10_000, 5_800, [{ asset: 'BTC', value: 5_800 }]))?.messageParams, 'c', c?.messageParams);
    expect(wrong).toEqual([]);
  });

  it('exact half with two coins and a line below the portfolio fires', async () => {
    const misses: string[] = [];
    // true share exactly 1/2: line L, BTC b, ETH e, assets A, with L*b/(b+e) = A/2, L <= A
    for (const [b, e, L, A] of [
      [200, 100, 225, 300],
      [300, 400, 700, 600],
      [5, 9, 7, 5],
      [3, 4, 700, 600],
      [700, 300, 1000, 1400],
      [1, 2, 300, 200],
      [2, 1, 300, 400],
    ]) {
      const card = await run(A, L, [{ asset: 'BTC', value: b }, { asset: 'ETH', value: e }]);
      if (!card) misses.push(`b=${b} e=${e} L=${L} A=${A}`);
    }
    // random sweep on cents
    let n = 0;
    for (let A = 100; A <= 5000 && misses.length < 20; A += 7) {
      for (const [b, e] of [[3, 4], [5, 2], [7, 3], [11, 6]]) {
        const L = (A / 2) * (b + e) / b; // exact half
        if (L > A || Math.round(L * 100) / 100 !== L) continue;
        n++;
        const card = await run(A, L, [{ asset: 'BTC', value: b }, { asset: 'ETH', value: e }]);
        if (!card) misses.push(`b=${b} e=${e} L=${L} A=${A}`);
      }
    }
    console.log('PROBE exact-half misses', n, JSON.stringify(misses));
    expect(misses).toEqual([]);
  });

  it('stale price still fires', async () => {
    const card = await run(10_000, 6_000, [{ asset: 'BTC', value: 6_000, priceAsOf: '2026-11-01' }]);
    console.log('PROBE stale price card:', card?.messageKey);
  });

  it('negative asset line (overdraft) gives a share over 100%', async () => {
    const card = await run(10_000, 12_000, [{ asset: 'BTC', value: 12_000 }]);
    console.log('PROBE crypto > assets:', card?.messageParams);
  });
});
