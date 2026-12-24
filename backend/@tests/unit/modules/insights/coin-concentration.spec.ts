import { riskyOutsideCrypto } from '@/modules/insights/analyzers/coin-concentration';

type Sheet = Parameters<typeof riskyOutsideCrypto>[0];

const line = (id: string, amount: number | null, riskLevel: 'low' | 'medium' | 'high' | null) => ({
  id,
  code: id,
  name: id,
  amount,
  capitalRole: null,
  riskLevel,
  isClassifiable: true,
});

/** A sheet whose crypto group holds the lines named in `cryptoIds`. */
const sheet = (
  assetsTotal: number | null,
  assetLines: ReturnType<typeof line>[],
  cryptoIds: string[],
): Sheet =>
  ({
    assetsTotal,
    assetLines,
    groups: [
      {
        key: 'crypto',
        side: 'asset',
        amount: null,
        changePercent: null,
        series: [],
        lines: cryptoIds.map(id => ({ id, code: id, name: id, amount: null })),
      },
    ],
  }) as Sheet;

describe('riskyOutsideCrypto', () => {
  it('counts another high-risk asset beside unlabelled coins', () => {
    const btc = 10_000;
    const fund = 6_000;
    const cash = 1_000;
    const total = btc + fund + cash;
    const lines = [line('crypto', btc, null), line('fund', fund, 'high'), line('cash', cash, 'low')];

    expect(riskyOutsideCrypto(sheet(total, lines, ['crypto']))).toBe(
      Math.round((fund / total) * 10_000) / 100,
    );
  });

  it('leaves out coins the person called risky', () => {
    const lines = [line('crypto', 6_000, 'high'), line('fund', 1_000, 'medium'), line('cash', 3_000, 'low')];

    expect(riskyOutsideCrypto(sheet(10_000, lines, ['crypto']))).toBe(10);
  });

  it('is zero when the coins are the only risk', () => {
    const lines = [line('crypto', 6_000, 'high'), line('cash', 4_000, 'low')];

    expect(riskyOutsideCrypto(sheet(10_000, lines, ['crypto']))).toBe(0);
  });

  it('is unknown while the total is, or when nothing is owned', () => {
    expect(riskyOutsideCrypto(sheet(null, [], []))).toBeNull();
    expect(riskyOutsideCrypto(sheet(0, [], []))).toBeNull();
  });
});
