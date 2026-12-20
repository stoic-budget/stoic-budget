import { InvestmentPriceSource } from '@/entities/investment-holding.entity';
import { InvestmentReturnsService } from '@/modules/investments/investment-returns.service';
import type { InvestmentFlow } from '@/modules/investments/investment-flows.service';
import { cryptoSource } from '@/modules/investments/returns-sources';

function daysAgo(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date.toISOString().slice(0, 10);
}

const fresh = { priceSource: InvestmentPriceSource.AUTO, pricedAt: new Date() };

interface AccountSeed {
  id: string;
  name?: string;
  value: number;
  holdings?: Array<{
    name: string;
    priceSource: InvestmentPriceSource;
    pricedAt: Date | null;
    priceCurrency?: string;
    noRate?: boolean;
  }>;
}

function createService(
  options: {
    accounts?: AccountSeed[];
    flows?: Array<Omit<InvestmentFlow, 'currency'>>;
    history?: Record<string, Array<{ date: string; amount: number }>>;
    /** The currency the balance entries are in, and its stored rates. */
    historyCurrency?: string;
    curve?: Array<{ date: string; rate: number }>;
    /** What the trades and the daily closes say an account was worth on a day. */
    priced?: Record<string, (date: string) => number | null>;
    /** The currencies those days had no rate for. */
    pricedMissing?: Array<{ currency: string; firstDay: string }>;
    /** The money the holdings' trades moved, asked for accounts kept by linked bank rows. */
    trades?: Array<Omit<InvestmentFlow, 'currency'>>;
    metals?: {
      accountId: string;
      value: number;
      lots: Array<{
        name: string;
        cost: number | null;
        acquiredOn: string | null;
        noRate?: boolean;
      }>;
      sales?: Array<{
        lotName: string;
        proceeds: number;
        costBasis: number | null;
        soldOn: string;
        acquiredOn: string | null;
      }>;
    };
    crypto?: {
      holdings: Array<{ value: number; cost: number | null; realized: number; basisIncomplete: boolean }>;
      unpriced?: Array<{ asset: string; amount: string }>;
      realizedClosed?: number;
      closedBasisIncomplete?: boolean;
      missingRates?: string[];
    };
  } = {},
) {
  const investments = {
    workspaceCurrency: vi.fn(async () => 'EUR'),
    listAccounts: vi.fn(async () =>
      (options.accounts ?? []).map(account => ({
        id: account.id,
        name: account.name ?? account.id,
        value: account.value,
        holdings: account.holdings ?? [{ name: 'Fund', ...fresh }],
      })),
    ),
    loadFlows: vi.fn(async () =>
      (options.flows ?? []).map(flow => ({ ...flow, currency: 'EUR' })),
    ),
    tradeFlows: vi.fn(async (_ws: string, accountIds: string[]) =>
      (options.trades ?? [])
        .filter(flow => accountIds.includes(flow.accountId))
        .map(flow => ({ ...flow, currency: 'EUR', fromTrades: true })),
    ),
    // Everything is already in euros: the dated conversion has its own tests.
    valueFlows: vi.fn(async (_ws: string, flows: InvestmentFlow[]) => ({
      flows: flows.map(flow => ({ ...flow, value: flow.amount })),
      missing: [],
    })),
  };
  const metals = {
    getSummary: vi.fn(async () => ({
      accountId: options.metals?.accountId ?? null,
      value: options.metals?.value ?? 0,
      lots: (options.metals?.lots ?? []).map(lot => ({ ...lot, ...fresh })),
      sales: options.metals?.sales ?? [],
    })),
  };
  const crypto = {
    getHoldings: vi.fn(async () => ({
      currency: 'EUR',
      holdings: options.crypto?.holdings ?? [],
      unpriced: options.crypto?.unpriced ?? [],
      realizedClosed: options.crypto?.realizedClosed ?? 0,
      closedBasisIncomplete: options.crypto?.closedBasisIncomplete ?? false,
      ...(options.crypto?.missingRates ? { missingRates: options.crypto.missingRates } : {}),
    })),
  };
  const balance = {
    getAccountHistory: vi.fn(async (_ws: string, accountId: string) =>
      (options.history?.[accountId] ?? []).map(point => ({
        ...point,
        currency: options.historyCurrency ?? 'EUR',
      })),
    ),
  };
  const exchangeRates = { getRateCurve: vi.fn(async () => options.curve ?? []) };

  return new InvestmentReturnsService(
    investments as never,
    investments as never,
    metals as never,
    crypto as never,
    balance as never,
    exchangeRates as never,
    {
      accountValuer: vi.fn(async () =>
        Object.assign(
          (accountId: string, date: string) => options.priced?.[accountId]?.(date) ?? null,
          { missing: () => options.pricedMissing ?? [] },
        ),
      ),
    } as never,
  );
}

describe('InvestmentReturnsService', () => {
  it('measures the whole history against the money put in', async () => {
    const service = createService({
      accounts: [{ id: 'broker', value: 1100 }],
      flows: [{ accountId: 'broker', date: daysAgo(400), amount: 1000, kind: 'contribution' }],
      history: { broker: [{ date: daysAgo(400), amount: 1000 }] },
    });

    const result = await service.getReturns('ws', 'all');

    expect(result.summary).toMatchObject({
      startValue: 0,
      endValue: 1100,
      contributions: 1000,
      gain: 100,
      netInvested: 1000,
      method: 'modified_dietz',
    });
    expect(result.summary.returnPercent).toBeCloseTo(10, 1);
    // Over a year: the annual rate is on offer, and a little under the total.
    expect(result.summary.annualizedMethod).toBe('xirr');
    expect(result.summary.annualizedPercent).toBeGreaterThan(8);
    expect(result.summary.annualizedPercent).toBeLessThan(10);
  });

  it('counts a dividend as return and a withdrawal as money taken back', async () => {
    const service = createService({
      accounts: [{ id: 'broker', value: 800 }],
      flows: [
        { accountId: 'broker', date: daysAgo(200), amount: 1000, kind: 'contribution' },
        { accountId: 'broker', date: daysAgo(100), amount: 300, kind: 'withdrawal' },
        { accountId: 'broker', date: daysAgo(50), amount: 40, kind: 'income' },
      ],
      history: { broker: [{ date: daysAgo(200), amount: 1000 }] },
    });

    const result = await service.getReturns('ws', 'all');

    // 800 held + 300 back + 40 paid out, against 1000 put in.
    expect(result.summary).toMatchObject({
      contributions: 1000,
      withdrawals: 300,
      income: 40,
      gain: 140,
      netInvested: 700,
    });
  });

  it('leaves a line out when its value at the start of the window is unknown', async () => {
    const service = createService({
      accounts: [
        { id: 'old', value: 5000 },
        { id: 'new', value: 1050 },
      ],
      flows: [
        { accountId: 'old', date: daysAgo(100), amount: 4000, kind: 'contribution' },
        { accountId: 'new', date: daysAgo(10), amount: 1000, kind: 'contribution' },
      ],
      history: { new: [{ date: daysAgo(10), amount: 1000 }] },
    });

    const result = await service.getReturns('ws', '30d');

    const old = result.sources.find(source => source.id === 'old');
    expect(old).toMatchObject({ includedInReturn: false, returnPercent: null });
    expect(old?.flags).toContain('opening_value_unknown');
    expect(result.flags).toContainEqual({ code: 'opening_value_unknown', sourceId: 'old' });
    expect(result.summary).toMatchObject({ startValue: 0, endValue: 1050, gain: 50 });
    // Thirty days is no year: no annual rate is extrapolated from it.
    expect(result.summary.annualizedPercent).toBeNull();
  });

  it('opens a window at the value entered by then', async () => {
    const service = createService({
      accounts: [{ id: 'broker', value: 1200 }],
      flows: [{ accountId: 'broker', date: daysAgo(100), amount: 1000, kind: 'contribution' }],
      history: {
        broker: [
          { date: daysAgo(100), amount: 1000 },
          { date: daysAgo(40), amount: 1100 },
        ],
      },
    });

    const result = await service.getReturns('ws', '30d');

    expect(result.summary).toMatchObject({ startValue: 1100, endValue: 1200, gain: 100 });
    expect(result.summary.returnPercent).toBeCloseTo(9.09, 2);
  });

  it('draws no curve when only a day inside the window has no rate', async () => {
    // The whole history opens at 0, so only the curve reads the days before the first quote.
    const service = createService({
      accounts: [{ id: 'broker', value: 1200 }],
      flows: [{ accountId: 'broker', date: daysAgo(100), amount: 1000, kind: 'contribution' }],
      history: { broker: [{ date: daysAgo(20), amount: 1100 }] },
      historyCurrency: 'XTS',
      curve: [{ date: daysAgo(10), rate: 1 }],
    });

    const result = await service.getReturns('ws', 'all');

    expect(result.flags).toContainEqual({ code: 'missing_fx', detail: 'XTS' });
    expect(result.series).toEqual([]);
    expect(result.summary).toMatchObject({ endValue: null, gain: null });
  });

  it('keeps an account with a holding that has no rate out of the return (#1218)', async () => {
    const service = createService({
      accounts: [
        {
          id: 'broker',
          value: 0,
          holdings: [{ name: 'Fund', ...fresh, priceCurrency: 'JPY', noRate: true }],
        },
      ],
      flows: [{ accountId: 'broker', date: daysAgo(100), amount: 1000, kind: 'contribution' }],
    });

    const result = await service.getReturns('ws', 'all');

    expect(result.sources[0]).toMatchObject({ includedInReturn: false });
    expect(result.flags).toContainEqual({ code: 'missing_fx', sourceId: 'broker', detail: 'JPY' });
    // The lines left in are not the portfolio: no summary and no curve.
    expect(result.summary).toMatchObject({ endValue: null, netInvested: null, gain: null });
    expect(result.series).toEqual([]);
  });

  it('counts the rated cost of a metal lot whose value alone has no rate (#1218)', async () => {
    const service = createService({
      metals: {
        accountId: 'metals',
        value: 2600,
        lots: [
          { name: 'ACME coin', cost: 2000, acquiredOn: daysAgo(100) },
          { name: 'Sample bar', cost: 2000, acquiredOn: daysAgo(100), noRate: true },
        ],
      },
    });

    const result = await service.getReturns('ws', 'all');

    expect(result.sources.find(source => source.kind === 'metals')?.contributions).toBe(4000);
    expect(result.summary.netInvested).toBeNull();
  });

  it('gives no opening value and no summary when a day is priced in a currency with no rate', async () => {
    const service = createService({
      accounts: [{ id: 'broker', value: 1200 }],
      flows: [{ accountId: 'broker', date: daysAgo(100), amount: 1000, kind: 'contribution' }],
      priced: { broker: () => null },
      pricedMissing: [{ currency: 'XTS', firstDay: daysAgo(30) }],
    });

    const result = await service.getReturns('ws', '30d');

    expect(result.sources[0]).toMatchObject({
      startValue: null,
      gain: null,
      includedInReturn: false,
    });
    expect(result.flags).toContainEqual({ code: 'missing_fx', detail: 'XTS' });
    expect(result.missing).toEqual([{ currency: 'XTS', firstDay: daysAgo(30) }]);
    expect(result.summary).toMatchObject({ startValue: null, endValue: null });
    expect(result.series).toEqual([]);
  });

  it('gives no opening value when the balance entered by then has no rate', async () => {
    const service = createService({
      accounts: [{ id: 'broker', value: 1200 }],
      flows: [{ accountId: 'broker', date: daysAgo(100), amount: 1000, kind: 'contribution' }],
      history: { broker: [{ date: daysAgo(40), amount: 1100 }] },
      historyCurrency: 'XTS',
      curve: [{ date: daysAgo(10), rate: 1 }],
    });

    const result = await service.getReturns('ws', '30d');

    expect(result.sources[0]).toMatchObject({
      startValue: null,
      gain: null,
      includedInReturn: false,
      flags: ['missing_fx'],
    });
  });

  it('gives no money in, income or gain for an account with a flow that has no rate', async () => {
    const service = createService({ accounts: [{ id: 'broker', value: 900 }] });
    const flow = { accountId: 'broker', date: daysAgo(100), currency: 'XTS', amount: 5 };
    (service as any).flowsService.valueFlows = async () => ({
      flows: [{ ...flow, kind: 'contribution', value: 0, unrated: true }],
      missing: ['XTS'],
    });

    const result = await service.getReturns('ws', 'all');

    expect(result.sources[0]).toMatchObject({
      contributions: null,
      income: null,
      gain: null,
      includedInReturn: false,
    });
    expect(result.summary.contributions).toBeNull();
  });

  it('does not take a value nobody paid for as a gain', async () => {
    const service = createService({ accounts: [{ id: 'gift', value: 3000 }] });

    const result = await service.getReturns('ws', 'all');

    expect(result.sources[0]).toMatchObject({ includedInReturn: false });
    expect(result.flags).toContainEqual({ code: 'no_contributions', sourceId: 'gift' });
    // Nothing is measured: no figure at all, not a portfolio worth 0 (#1377).
    expect(result.summary).toMatchObject({ endValue: null, netInvested: null, gain: null });
    expect(result.series).toEqual([]);
  });

  describe('headline over the lines in the return only (#1377)', () => {
    it('gives no figures when the one account has no known start, and keeps its value on its row', async () => {
      const service = createService({
        accounts: [{ id: 'acme', value: 300 }],
        flows: [{ accountId: 'acme', date: daysAgo(41), amount: 280, kind: 'contribution' }],
      });

      const result = await service.getReturns('ws', '30d');

      expect(result.sources[0]).toMatchObject({ includedInReturn: false, endValue: 300 });
      expect(result.summary).toMatchObject({ endValue: null, netInvested: null, gain: null, returnPercent: null });
      expect(result.series).toEqual([]);
    });

    it('adds up only the counted account, with the gift on its own row', async () => {
      const service = createService({
        accounts: [
          { id: 'broker', value: 1100 },
          { id: 'gift', value: 300 },
        ],
        flows: [{ accountId: 'broker', date: daysAgo(10), amount: 1000, kind: 'contribution' }],
      });

      const result = await service.getReturns('ws', 'all');

      expect(result.summary).toMatchObject({ endValue: 1100, netInvested: 1000, gain: 100 });
      expect(result.series.at(-1)).toMatchObject({ value: 1100, netContributed: 1000 });
      expect(result.sources.find(source => source.id === 'gift')).toMatchObject({
        includedInReturn: false,
        endValue: 300,
      });
    });

    it('keeps the known cost of metals left out of the return out of Net invested', async () => {
      const service = createService({
        accounts: [{ id: 'broker', value: 1100 }],
        flows: [{ accountId: 'broker', date: daysAgo(10), amount: 1000, kind: 'contribution' }],
        metals: {
          accountId: 'metals-account',
          value: 4000,
          lots: [
            { name: 'Krugerrand', cost: 1800, acquiredOn: daysAgo(300) },
            { name: 'Silver bar', cost: null, acquiredOn: null },
          ],
        },
      });

      const result = await service.getReturns('ws', 'all');

      expect(result.sources.find(source => source.kind === 'metals')).toMatchObject({ includedInReturn: false });
      expect(result.summary).toMatchObject({ endValue: 1100, netInvested: 1000, gain: 100 });
    });
  });

  it('keeps metals out of the return while a lot has no cost, and names it', async () => {
    const service = createService({
      metals: {
        accountId: 'metals-account',
        value: 4000,
        lots: [
          { name: 'Krugerrand', cost: 1800, acquiredOn: daysAgo(300) },
          { name: 'Silver bar', cost: null, acquiredOn: null },
        ],
      },
    });

    const result = await service.getReturns('ws', 'all');

    expect(result.sources[0]).toMatchObject({ kind: 'metals', includedInReturn: false });
    expect(result.flags).toContainEqual({
      code: 'metal_cost_missing',
      sourceId: 'metals-account',
      detail: 'Silver bar',
    });
  });

  it('counts a metal sale as the original cost going in and the proceeds coming out', async () => {
    const service = createService({
      metals: {
        accountId: 'metals-account',
        value: 2000,
        lots: [{ name: 'Bar', cost: 1500, acquiredOn: daysAgo(300) }],
        sales: [
          {
            lotName: 'Bar',
            proceeds: 900,
            costBasis: 500,
            soldOn: daysAgo(20),
            acquiredOn: daysAgo(300),
          },
        ],
      },
    });

    const result = await service.getReturns('ws', 'all');

    // 2000 left + 900 back, against 2000 paid.
    expect(result.summary).toMatchObject({ contributions: 2000, withdrawals: 900, gain: 900 });
  });

  it('lists crypto on its whole history and keeps it out of the return', async () => {
    const service = createService({
      accounts: [{ id: 'broker', value: 1000 }],
      flows: [{ accountId: 'broker', date: daysAgo(10), amount: 1000, kind: 'contribution' }],
      crypto: {
        holdings: [
          { value: 3000, cost: 2000, realized: 500, basisIncomplete: false },
          { value: 100, cost: null, realized: 0, basisIncomplete: true },
        ],
        unpriced: [{ asset: 'XYZ', amount: '5' }],
      },
    });

    const result = await service.getReturns('ws', 'all');

    const crypto = result.sources.find(source => source.kind === 'crypto');
    // Net in: 2000 held at cost less 500 already taken as profit.
    expect(crypto).toMatchObject({
      scope: 'all_time',
      endValue: 3100,
      contributions: 1500,
      gain: 1600,
      includedInReturn: false,
    });
    expect(crypto?.flags).toEqual([
      'crypto_not_in_return',
      'crypto_basis_incomplete',
      'crypto_unpriced',
    ]);
    expect(result.summary.endValue).toBe(1000);
  });

  it('keeps the crypto line while a fully sold coin waits for a rate', () => {
    const source = cryptoSource({ holdings: [], unpriced: [], realizedClosed: null } as never);

    expect(source?.row).toMatchObject({ contributions: null, gain: null });
  });

  it('flags the crypto line when there is no USD rate to the workspace currency (#787)', async () => {
    const holdings = [{ value: 3000, cost: 2000, realized: 0, basisIncomplete: false }];
    const service = createService({ crypto: { holdings, missingRates: ['USD'] } });

    const result = await service.getReturns('ws', 'all');

    // No value without a rate: the line is left out and the page names the missing rate.
    expect(result.sources.find(source => source.kind === 'crypto')).toBeUndefined();
    expect(result.flags).toContainEqual({ code: 'missing_fx', detail: 'USD' });
    expect(result.flags.some(flag => flag.code === 'crypto_face_value')).toBe(false);
  });

  it('does not flag the crypto line when the USD rate is there', async () => {
    const holdings = [{ value: 3000, cost: 2000, realized: 0, basisIncomplete: false }];
    const service = createService({ crypto: { holdings } });

    const result = await service.getReturns('ws', 'all');

    const crypto = result.sources.find(source => source.kind === 'crypto');
    expect(crypto?.flags).toEqual(['crypto_not_in_return']);
    expect(result.flags.some(flag => flag.code === 'crypto_face_value')).toBe(false);
  });

  it('keeps the gain of a coin sold to the last unit in the crypto line (#655)', async () => {
    const held = createService({
      crypto: { holdings: [{ value: 3000, cost: 2000, realized: 0, basisIncomplete: false }], realizedClosed: 400 },
    });
    // Nothing held any more, everything sold at a profit.
    const soldOut = createService({ crypto: { holdings: [], realizedClosed: 400 } });

    const kept = (await held.getReturns('ws', 'all')).sources.find(source => source.kind === 'crypto');
    const sold = (await soldOut.getReturns('ws', 'all')).sources.find(source => source.kind === 'crypto');

    expect(kept).toMatchObject({ contributions: 1600, gain: 1400 });
    expect(sold).toMatchObject({ endValue: 0, contributions: -400, gain: 400 });
    const partial = createService({ crypto: { holdings: [], realizedClosed: 400, closedBasisIncomplete: true } });
    const flagged = (await partial.getReturns('ws', 'all')).sources.find(source => source.kind === 'crypto');
    expect(flagged?.flags).toContain('crypto_basis_incomplete');
  });

  it('says which prices the figures stand on are old', async () => {
    const old = new Date();
    old.setDate(old.getDate() - 10);
    const service = createService({
      accounts: [
        {
          id: 'broker',
          value: 1000,
          holdings: [
            { name: 'ACME', priceSource: InvestmentPriceSource.AUTO, pricedAt: old },
            { name: 'House fund', priceSource: InvestmentPriceSource.MANUAL, pricedAt: old },
          ],
        },
      ],
      flows: [{ accountId: 'broker', date: daysAgo(30), amount: 900, kind: 'contribution' }],
    });

    const result = await service.getReturns('ws', 'all');

    // An automatic quote is stale after days; a hand-entered one only after a month.
    expect(result.flags).toContainEqual({
      code: 'stale_price',
      sourceId: 'broker',
      detail: 'ACME',
    });
    expect(result.flags.some(flag => flag.code === 'manual_price')).toBe(false);
    expect(result.sources[0].includedInReturn).toBe(true);
  });

  it('draws the value against the net money in, ending on today’s value', async () => {
    const service = createService({
      accounts: [{ id: 'broker', value: 1300 }],
      flows: [
        { accountId: 'broker', date: daysAgo(20), amount: 1000, kind: 'contribution' },
        { accountId: 'broker', date: daysAgo(10), amount: 200, kind: 'contribution' },
      ],
      history: {
        broker: [
          { date: daysAgo(20), amount: 1000 },
          { date: daysAgo(10), amount: 1250 },
        ],
      },
    });

    const result = await service.getReturns('ws', '30d');

    const at = (date: string) => result.series.find(point => point.date === date);
    expect(at(daysAgo(25))).toMatchObject({ value: 0, netContributed: 0 });
    expect(at(daysAgo(15))).toMatchObject({ value: 1000, netContributed: 1000 });
    expect(at(daysAgo(5))).toMatchObject({ value: 1250, netContributed: 1200 });
    expect(result.series[result.series.length - 1]).toMatchObject({
      date: daysAgo(0),
      value: 1300,
      netContributed: 1200,
    });
  });

  describe('past prices', () => {
    it('opens a window at what the trades held at that day\'s close when nothing was entered', async () => {
      const service = createService({
        accounts: [{ id: 'broker', value: 1050 }],
        flows: [{ accountId: 'broker', date: daysAgo(400), amount: 1000, kind: 'contribution' }],
        trades: [{ accountId: 'broker', date: daysAgo(400), amount: 1000, kind: 'contribution' }],
        priced: { broker: () => 980 },
      });

      const result = await service.getReturns('ws', '30d');

      const broker = result.sources.find(source => source.id === 'broker');
      expect(broker).toMatchObject({ includedInReturn: true, startValue: 980 });
      expect(broker?.flags).not.toContain('opening_value_unknown');
      expect(result.summary).toMatchObject({ startValue: 980, endValue: 1050, gain: 70 });
    });

    it('keeps the balance entered by then over the priced value', async () => {
      const service = createService({
        accounts: [{ id: 'broker', value: 1200 }],
        flows: [{ accountId: 'broker', date: daysAgo(100), amount: 1000, kind: 'contribution' }],
        history: { broker: [{ date: daysAgo(40), amount: 1100 }] },
        priced: { broker: () => 999 },
      });

      const result = await service.getReturns('ws', '30d');

      expect(result.summary.startValue).toBe(1100);
    });

    it('says the opening is unknown when money paid in was invested only inside the window', async () => {
      const bought = daysAgo(20);
      const service = createService({
        accounts: [{ id: 'broker', value: 900 }],
        flows: [{ accountId: 'broker', date: daysAgo(40), amount: 900, kind: 'contribution' }],
        trades: [{ accountId: 'broker', date: bought, amount: 900, kind: 'contribution' }],
        // Nothing was held yet when the window opened: the 900 waited as cash.
        priced: { broker: date => (date < bought ? 0 : 900) },
      });

      const result = await service.getReturns('ws', '30d');

      expect(result.flags).toContainEqual({ code: 'opening_value_unknown', sourceId: 'broker' });
      expect(result.sources[0]).toMatchObject({ includedInReturn: false });
      // Nothing left in the return: no gain at all, not a 0 (#1377).
    expect(result.summary.gain).toBeNull();
    });

    it('says the opening is unknown when part of the money paid in was still uninvested', async () => {
      const second = daysAgo(20);
      const service = createService({
        accounts: [{ id: 'broker', value: 1800 }],
        flows: [{ accountId: 'broker', date: daysAgo(40), amount: 1800, kind: 'contribution' }],
        trades: [
          { accountId: 'broker', date: daysAgo(35), amount: 900, kind: 'contribution' },
          { accountId: 'broker', date: second, amount: 900, kind: 'contribution' },
        ],
        priced: { broker: date => (date < second ? 900 : 1800) },
      });

      const result = await service.getReturns('ws', '30d');

      expect(result.flags).toContainEqual({ code: 'opening_value_unknown', sourceId: 'broker' });
    });

    it('opens at nothing held when the trades are the money moves themselves', async () => {
      const bought = daysAgo(20);
      const service = createService({
        accounts: [{ id: 'broker', value: 950 }],
        flows: [
          { accountId: 'broker', date: daysAgo(60), amount: 500, kind: 'contribution', fromTrades: true },
          { accountId: 'broker', date: daysAgo(45), amount: 520, kind: 'withdrawal', fromTrades: true },
          { accountId: 'broker', date: bought, amount: 900, kind: 'contribution', fromTrades: true },
        ],
        // Sold out before the window, bought again inside it.
        priced: { broker: date => (date < daysAgo(45) ? 500 : date < bought ? 0 : 900) },
      });

      const result = await service.getReturns('ws', '30d');

      expect(result.sources[0]).toMatchObject({ includedInReturn: true, startValue: 0 });
      expect(result.summary).toMatchObject({ startValue: 0, endValue: 950, gain: 50 });
    });

    it('still says the opening is unknown when the closes cannot tell', async () => {
      const service = createService({
        accounts: [{ id: 'broker', value: 1050 }],
        flows: [{ accountId: 'broker', date: daysAgo(400), amount: 1000, kind: 'contribution' }],
        priced: { broker: () => null },
      });

      const result = await service.getReturns('ws', '30d');

      expect(result.flags).toContainEqual({ code: 'opening_value_unknown', sourceId: 'broker' });
    });

    it('draws the days before the first entry at their priced value, not at zero', async () => {
      const firstEntry = daysAgo(10);
      const service = createService({
        accounts: [{ id: 'broker', value: 1200 }],
        flows: [{ accountId: 'broker', date: daysAgo(60), amount: 1000, kind: 'contribution' }],
        trades: [{ accountId: 'broker', date: daysAgo(60), amount: 1000, kind: 'contribution' }],
        history: { broker: [{ date: firstEntry, amount: 1150 }] },
        priced: { broker: date => (date < firstEntry ? 1000 : 5) },
      });

      const result = await service.getReturns('ws', '30d');

      const before = result.series.filter(point => point.date < firstEntry);
      const after = result.series.filter(point => point.date >= firstEntry && point.date < result.to);
      expect(before.length).toBeGreaterThan(0);
      expect(before.every(point => point.value === 1000)).toBe(true);
      // Once a balance is entered, it is what the line shows.
      expect(after.every(point => point.value === 1150)).toBe(true);
    });
  });
});
