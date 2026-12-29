import { BalanceAccountType, CapitalRole, RiskLevel } from '@/entities/balance-account.entity';
import { NetWorthService } from '@/modules/net-worth/net-worth.service';
import { NET_WORTH_SCOPE } from '@/modules/balance/balance-cash-series';
import { PERSONAL_BALANCE_ACCOUNTS } from '@/modules/balance/balance-personal-accounts';

const WORKSPACE_ID = 'workspace-1';

interface AccountSeed {
  id: string;
  code: string;
  name: string;
  accountType: BalanceAccountType;
  parentId?: string | null;
  position?: number;
  capitalRole?: CapitalRole | null;
  riskLevel?: RiskLevel | null;
  debtWalletId?: string | null;
  debtAccountId?: string | null;
  depreciationRate?: string | null;
  attributes?: Record<string, unknown> | null;
}

interface SnapshotSeed {
  accountId: string;
  snapshotDate: string;
  amount: number;
  currency?: string;
}

/** The default chart of accounts, trimmed to what these tests care about. */
const ACCOUNTS: AccountSeed[] = [
  { id: 'a-noncurrent', code: 'ASSET_NON_CURRENT', name: 'Внеоборотные', accountType: BalanceAccountType.ASSET, position: 0 },
  { id: 'a-fixed', code: 'ASSET_FIXED', name: 'Основные средства', accountType: BalanceAccountType.ASSET, parentId: 'a-noncurrent' },
  { id: 'a-cash', code: 'ASSET_CASH', name: 'Деньги', accountType: BalanceAccountType.ASSET, position: 2 },
  { id: 'l-borrowed', code: 'LIABILITY_BORROWED', name: 'Ссудный капитал', accountType: BalanceAccountType.LIABILITY, position: 1 },
  { id: 'e-section', code: 'EQUITY_SECTION', name: 'Собственный капитал', accountType: BalanceAccountType.EQUITY, position: 0 },
  { id: 'e-authorized', code: 'EQUITY_AUTHORIZED', name: 'Уставный капитал', accountType: BalanceAccountType.EQUITY, parentId: 'e-section' },
];

function daysAgo(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().split('T')[0];
}

function today(): string {
  return daysAgo(0);
}

function nextDay(date: string): string {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().split('T')[0];
}

function createService(options: {
  accounts?: AccountSeed[];
  snapshots?: SnapshotSeed[];
  /** Cash per currency; a function of the day when it has to move. */
  cash?: Record<string, number | ((date: string) => number)>;
  /** What cards and loans owe per currency, the same on every day. */
  debts?: Record<string, number | ((date: string) => number)>;
  /** What cards and loans paid past zero hold per currency, the same on every day. */
  credit?: Record<string, number>;
  /** Rows left out of cash, or of the debts, for want of a rate: currency to its first such day. */
  cashLeftOut?: Record<string, string>;
  debtsLeftOut?: Record<string, string>;
  /** Holdings without a rate: per account, the currency and the day it was added. */
  unratedHoldings?: Record<string, { currency: string; added: string }>;
  /** Money that came in, by day. */
  income?: Record<string, { amount: number; currency?: string }>;
  /** Balance adjustments dated in the window, per currency: on a cash account, or on a debt. */
  adjustments?: Array<{ debt: boolean; currency: string; amount: number }>;
  /** What was paid into an account during the window, by currency. */
  contributions?: Record<string, Record<string, number>>;
  /** Ids of the accounts set not to count in net worth. */
  leftOut?: string[];
  /** Rate curve to KZT by currency; absent means no rate at all. */
  rates?: Record<string, number | Array<{ date: string; rate: number }>>;
  /** Spot price of one ounce, by day; absent means that day has no quote. */
  metalRate?: number | ((date: string) => number | null);
  /** What each linked loan account owes, by currency; null for a closed one. */
  walletDebts?: Record<string, { name: string; owed: Record<string, number> | null }>;
}) {
  const accounts = (options.accounts ?? ACCOUNTS).map(account => ({
    parentId: null,
    position: 0,
    nameEn: null,
    nameKk: null,
    capitalRole: null,
    riskLevel: null,
    debtWalletId: null,
    debtAccountId: null,
    depreciationRate: null,
    attributes: null,
    isAutoComputed: false,
    workspaceId: WORKSPACE_ID,
    ...account,
  }));

  const snapshots = (options.snapshots ?? []).map(snapshot => ({ currency: 'KZT', ...snapshot }));

  const snapshotQueryBuilder: any = {
    select: vi.fn(() => snapshotQueryBuilder),
    where: vi.fn(() => snapshotQueryBuilder),
    andWhere: vi.fn(() => snapshotQueryBuilder),
    orderBy: vi.fn(() => snapshotQueryBuilder),
    addOrderBy: vi.fn(() => snapshotQueryBuilder),
    getMany: vi.fn(async () => snapshots),
    getRawOne: vi.fn(async () => ({ earliest: snapshots[0]?.snapshotDate ?? null })),
  };

  const transactionQueryBuilder: any = {
    getRawOne: vi.fn(async () => ({ earliest: null })),
    // The income walk groups by day and currency; the earliest-date lookup
    // takes a single row. Both run through the same builder.
    getRawMany: vi.fn(async () =>
      Object.entries(options.income ?? {}).map(([date, row]) => ({
        date,
        currency: row.currency ?? 'KZT',
        credit: String(row.amount),
      })),
    ),
  };
  for (const method of [
    'select',
    'addSelect',
    'leftJoin',
    'where',
    'andWhere',
    'groupBy',
    'addGroupBy',
    'orderBy',
  ]) {
    transactionQueryBuilder[method] = vi.fn(() => transactionQueryBuilder);
  }

  const balanceService = {
    seedDefaultAccounts: vi.fn(async () => undefined),
    getCashSeries: vi.fn(async (_workspaceId: string, dates: string[], _scope?: unknown, missing?: Map<string, string>) => {
      const cash = options.cash ?? {};
      for (const [code, day] of Object.entries(options.cashLeftOut ?? {})) missing?.set(code, day);
      return new Map(
        dates.map(date => [
          date,
          new Map(
            Object.entries(cash).map(([code, amount]) => [
              code,
              typeof amount === 'function' ? amount(date) : amount,
            ]),
          ),
        ]),
      );
    }),
    // `debts` are a loan's; the cards owe nothing.
    getDebtSeries: vi.fn(async (_workspaceId: string, dates: string[], _scope?: unknown, missing?: Map<string, string>) => {
      for (const [code, day] of Object.entries(options.debtsLeftOut ?? {})) missing?.set(code, day);
      return {
      total: new Map(
        dates.map(date => [
          date,
          new Map(
            Object.entries(options.debts ?? {}).map(([code, owed]) => [
              code,
              typeof owed === 'function' ? owed(date) : owed,
            ]),
          ),
        ]),
      ),
      cards: new Map(dates.map(date => [date, new Map()])),
      credit: new Map(dates.map(date => [date, new Map(Object.entries(options.credit ?? {}))])),
      };
    }),
    walletsLeftOutOfNetWorth: vi.fn(async () => options.leftOut ?? []),
    // The adjustments query reads the rows the way the cash and debt series do.
    cashSources: {
      transactions: {
        query: vi.fn(async () =>
          (options.adjustments ?? []).map(row => ({
            debt: row.debt,
            accountCurrency: row.currency,
            currency: row.currency,
            date: daysAgo(10),
            net: String(row.amount),
          })),
        ),
      },
      exchangeRates: {},
    },
  } as any;

  const exchangeRates = {
    getRateCurve: vi.fn(async (from: string, _to: string, fromDate: string) => {
      const rate = options.rates?.[from];
      if (rate === undefined) {
        return [];
      }
      return typeof rate === 'number' ? [{ date: fromDate, rate }] : rate;
    }),
    getRateQuote: vi.fn(async (_from: string, _to: string, date: string) => {
      const spot =
        typeof options.metalRate === 'function' ? options.metalRate(date) : (options.metalRate ?? null);
      return spot ? { rate: spot, rateDate: date, stale: false } : null;
    }),
    // The same lookup, rate only: what the ounce series asks.
    getRateOrNull: vi.fn(async (_from: string, _to: string, date: string) => {
      const spot =
        typeof options.metalRate === 'function' ? options.metalRate(date) : (options.metalRate ?? null);
      return spot || null;
    }),
  } as any;

  const investments = {
    contributionsBetween: vi.fn(
      async () =>
        new Map(
          Object.entries(options.contributions ?? {}).map(([accountId, perCurrency]) => [
            accountId,
            new Map(Object.entries(perCurrency)),
          ]),
        ),
    ),
    valueByAssetClass: vi.fn(async () => ({
      totals: new Map(),
      unratedFrom: new Map(
        Object.entries(options.unratedHoldings ?? {}).map(([id, holding]) => [id, holding.added]),
      ),
      missing: Object.values(options.unratedHoldings ?? {}).map(holding => ({
        currency: holding.currency,
        firstDay: holding.added,
      })),
    })),
  } as any;

  const propertyService = {
    linkedWalletDebts: vi.fn(async (_workspaceId: string, ids: string[]) => {
      const debts = options.walletDebts ?? {};
      return new Map(
        ids
          .filter(id => debts[id])
          .map(id => [
            id,
            {
              name: debts[id].name,
              owed: debts[id].owed ? new Map(Object.entries(debts[id].owed)) : null,
            },
          ]),
      );
    }),
  } as any;

  const service = new NetWorthService(
    { find: vi.fn(async () => accounts) } as any,
    { createQueryBuilder: vi.fn(() => snapshotQueryBuilder) } as any,
    { createQueryBuilder: vi.fn(() => transactionQueryBuilder) } as any,
    { findOne: vi.fn(async () => ({ currency: 'KZT' })) } as any,
    balanceService,
    propertyService,
    exchangeRates,
    investments,
    investments,
  );

  return {
    service,
    balanceService,
    propertyService,
    exchangeRates,
    investments,
    transactionQueryBuilder,
  };
}

describe('NetWorthService', () => {
  it('reports assets minus liabilities, ignoring equity', async () => {
    const { service } = createService({
      snapshots: [
        { accountId: 'a-fixed', snapshotDate: daysAgo(200), amount: 1000 },
        { accountId: 'l-borrowed', snapshotDate: daysAgo(200), amount: 400 },
        { accountId: 'e-authorized', snapshotDate: daysAgo(200), amount: 900 },
      ],
      cash: { KZT: 200 },
    });

    const result = await service.getNetWorth(WORKSPACE_ID, { range: '90d' });

    // 1000 fixed + 200 cash − 400 borrowed. Equity is the balancing side of
    // the sheet, not a debt, so it must not move the number.
    expect(result.current).toBe(800);
    expect(result.assetsTotal).toBe(1200);
    expect(result.liabilitiesTotal).toBe(400);
  });

  it('counts what the cards and loans on the Accounts page owe as a liability', async () => {
    const { service } = createService({
      accounts: [
        ...ACCOUNTS,
        {
          id: 'l-debts',
          code: 'LIABILITY_ACCOUNT_DEBTS',
          name: 'Кредитные карты и кредиты',
          accountType: BalanceAccountType.LIABILITY,
          parentId: 'l-borrowed',
        },
      ],
      cash: { KZT: 500 },
      debts: { KZT: 120 },
    });

    const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d' });

    expect(result.liabilitiesTotal).toBe(120);
    expect(result.current).toBe(380);
  });

  it('counts a card paid past zero as cash, not as a smaller debt (#1984)', async () => {
    const { service } = createService({
      accounts: [
        ...ACCOUNTS,
        {
          id: 'l-debts',
          code: 'LIABILITY_ACCOUNT_DEBTS',
          name: 'Кредитные карты и кредиты',
          accountType: BalanceAccountType.LIABILITY,
          parentId: 'l-borrowed',
        },
      ],
      cash: { KZT: 500 },
      debts: { KZT: 200 },
      credit: { KZT: 50 },
    });

    const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d' });

    expect(result.liabilitiesTotal).toBe(200);
    expect(result.assetsTotal).toBe(550);
    expect(result.current).toBe(350);
  });

  it('leaves cash unknown while a card whose balance has no rate may hold some of it (#1984)', async () => {
    const { service } = createService({
      accounts: [
        ...ACCOUNTS,
        {
          id: 'l-debts',
          code: 'LIABILITY_ACCOUNT_DEBTS',
          name: 'Кредитные карты и кредиты',
          accountType: BalanceAccountType.LIABILITY,
          parentId: 'l-borrowed',
        },
      ],
      cash: { KZT: 500 },
      credit: { KZT: 50 },
      debtsLeftOut: { GBP: daysAgo(5) },
    });

    const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d' });

    expect(result.groups.find(group => group.key === 'cash')?.amount).toBeNull();
    expect(result.assetsTotal).toBeNull();
    expect(result.missingRates).toEqual(['GBP']);
  });

  it('counts the cards and loans of a household seeded with its own chart (#2061)', async () => {
    // A new household workspace starts from the household chart, not the company one.
    const { service } = createService({
      accounts: PERSONAL_BALANCE_ACCOUNTS.map(definition => ({
        id: `acc-${definition.code}`,
        code: definition.code,
        name: definition.name,
        accountType: definition.accountType,
        parentId: definition.parentCode ? `acc-${definition.parentCode}` : null,
        position: definition.position,
      })),
      cash: { KZT: 1000 },
      debts: { KZT: 500 },
    });

    const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d' });

    expect(result.liabilitiesTotal).toBe(500);
    expect(result.current).toBe(500);
  });

  it('holds an account at its last entered value until the next one', async () => {
    const { service } = createService({
      snapshots: [
        { accountId: 'a-fixed', snapshotDate: daysAgo(80), amount: 500 },
        { accountId: 'a-fixed', snapshotDate: daysAgo(10), amount: 900 },
      ],
    });

    const result = await service.getNetWorth(WORKSPACE_ID, { range: '90d' });
    const values = result.series.map(point => point.value);

    expect(values[0]).toBe(0); // before the first snapshot
    expect(values).toContain(500); // held between the two
    expect(values[values.length - 1]).toBe(900);
  });

  it('ends the window on a past day when asked, ignoring what came later', async () => {
    const { service } = createService({
      snapshots: [
        { accountId: 'a-fixed', snapshotDate: daysAgo(80), amount: 500 },
        { accountId: 'a-fixed', snapshotDate: daysAgo(10), amount: 900 },
      ],
    });

    const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d', to: daysAgo(40) });

    expect(result.series[result.series.length - 1].date).toBe(daysAgo(40));
    expect(result.current).toBe(500);
    expect(result.byAssetClass).toEqual([]);
  });

  it('reads a day after today as today', async () => {
    const { service } = createService({
      snapshots: [{ accountId: 'a-fixed', snapshotDate: daysAgo(10), amount: 900 }],
    });

    const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d', to: '2999-01-31' });

    expect(result.series[result.series.length - 1].date).toBe(daysAgo(0));
    expect(result.current).toBe(900);
  });

  it('reads cash for every single day, not for a handful of sampled dates', async () => {
    const { service, balanceService } = createService({ cash: { KZT: 777 } });

    const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d' });
    const dates: string[] = balanceService.getCashSeries.mock.calls[0][1];

    expect(dates[dates.length - 1]).toBe(today());
    expect(dates).toEqual([...new Set(dates)].sort());
    // Consecutive days: a gap would mean a movement nobody can see.
    for (let index = 1; index < dates.length; index += 1) {
      expect(dates[index]).toBe(nextDay(dates[index - 1]));
    }
    expect(result.current).toBe(777);
  });

  it('converts cash and snapshots in other currencies at the rate of each day', async () => {
    const { service, exchangeRates } = createService({
      snapshots: [{ accountId: 'a-fixed', snapshotDate: daysAgo(200), amount: 10, currency: 'EUR' }],
      cash: { KZT: 100, USD: 2 },
      // The rate moves: today EUR is worth more than it was.
      rates: {
        EUR: [
          { date: daysAgo(400), rate: 500 },
          { date: today(), rate: 600 },
        ],
        USD: 450,
      },
    });

    const result = await service.getNetWorth(WORKSPACE_ID, { range: '90d' });

    expect(result.series[0].value).toBe(10 * 500 + 100 + 2 * 450);
    expect(result.current).toBe(10 * 600 + 100 + 2 * 450);
    expect(result.missingRates).toEqual([]);
  });

  it('asks for one rate curve per currency rather than a rate per day', async () => {
    const { service, exchangeRates } = createService({
      snapshots: [{ accountId: 'a-fixed', snapshotDate: daysAgo(200), amount: 10, currency: 'EUR' }],
      cash: { KZT: 100, USD: 2 },
      rates: { EUR: 500, USD: 450 },
    });

    await service.getNetWorth(WORKSPACE_ID, { range: '1y' });

    // Two foreign currencies over a year: two calls, not seven hundred.
    expect(exchangeRates.getRateCurve).toHaveBeenCalledTimes(2);
    expect(exchangeRates.getRateCurve).toHaveBeenCalledWith(
      'EUR',
      'KZT',
      expect.any(String),
      today(),
      WORKSPACE_ID,
    );
  });

  it('leaves out an amount without a rate and names its currency', async () => {
    const { service } = createService({
      snapshots: [{ accountId: 'a-fixed', snapshotDate: daysAgo(10), amount: 50, currency: 'CHF' }],
      cash: { KZT: 100 },
    });

    const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d' });

    expect(result.current).toBeNull();
    expect(result.missingRates).toEqual(['CHF']);
  });

  it('reports the change across the window and its percentage', async () => {
    const { service } = createService({
      snapshots: [
        { accountId: 'a-fixed', snapshotDate: daysAgo(200), amount: 1000 },
        { accountId: 'a-fixed', snapshotDate: daysAgo(5), amount: 1500 },
      ],
    });

    const result = await service.getNetWorth(WORKSPACE_ID, { range: '90d' });

    expect(result.previous).toBe(1000);
    expect(result.current).toBe(1500);
    expect(result.change).toBe(500);
    expect(result.changePercent).toBe(50);
  });

  it('omits the percentage when there is nothing to take a percentage of', async () => {
    const { service } = createService({
      snapshots: [{ accountId: 'a-fixed', snapshotDate: daysAgo(5), amount: 1500 }],
    });

    const result = await service.getNetWorth(WORKSPACE_ID, { range: '90d' });

    expect(result.previous).toBe(0);
    expect(result.changePercent).toBeNull();
  });

  it('groups the allocation by top-level section and drops empty ones', async () => {
    const { service } = createService({
      snapshots: [{ accountId: 'a-fixed', snapshotDate: daysAgo(30), amount: 750 }],
      cash: { KZT: 250 },
    });

    const result = await service.getNetWorth(WORKSPACE_ID, { range: '90d' });

    expect(result.breakdown).toEqual([
      { code: 'ASSET_NON_CURRENT', name: 'Внеоборотные', amount: 750, percent: 75 },
      { code: 'ASSET_CASH', name: 'Деньги', amount: 250, percent: 25 },
    ]);
  });

  it('treats cash as low risk regardless of what is stored against it', async () => {
    const { service } = createService({
      accounts: [
        {
          id: 'a-cash',
          code: 'ASSET_CASH',
          name: 'Деньги',
          accountType: BalanceAccountType.ASSET,
          riskLevel: RiskLevel.HIGH,
        },
      ],
      cash: { KZT: 500 },
    });

    const result = await service.getNetWorth(WORKSPACE_ID, { range: '90d' });
    const cash = result.assetLines.find(line => line.code === 'ASSET_CASH');

    expect(cash?.riskLevel).toBe(RiskLevel.LOW);
    expect(cash?.isClassifiable).toBe(false);
    expect(result.riskyPercent).toBe(0);
  });

  it('measures the risky share against all assets, not just classified ones', async () => {
    const { service } = createService({
      accounts: [
        {
          id: 'a-fixed',
          code: 'ASSET_FIXED',
          name: 'Основные средства',
          accountType: BalanceAccountType.ASSET,
          riskLevel: RiskLevel.HIGH,
        },
        {
          id: 'a-other',
          code: 'ASSET_INVENTORY',
          name: 'Запасы',
          accountType: BalanceAccountType.ASSET,
        },
      ],
      snapshots: [
        { accountId: 'a-fixed', snapshotDate: daysAgo(30), amount: 300 },
        { accountId: 'a-other', snapshotDate: daysAgo(30), amount: 700 },
      ],
    });

    const result = await service.getNetWorth(WORKSPACE_ID, { range: '90d' });

    // 300 of 1000 is high risk; the unclassified 700 counts in the
    // denominator, so the share understates rather than invents risk.
    expect(result.riskyPercent).toBe(30);
    expect(result.byRisk).toEqual([
      { key: null, amount: 700, percent: 70 },
      { key: RiskLevel.HIGH, amount: 300, percent: 30 },
    ]);
  });

  it('groups assets by the role the user assigned them', async () => {
    const { service } = createService({
      accounts: [
        {
          id: 'a-fixed',
          code: 'ASSET_FIXED',
          name: 'Основные средства',
          accountType: BalanceAccountType.ASSET,
          capitalRole: CapitalRole.INCOME,
        },
        {
          id: 'a-other',
          code: 'ASSET_INVENTORY',
          name: 'Запасы',
          accountType: BalanceAccountType.ASSET,
          capitalRole: CapitalRole.DRAIN,
        },
      ],
      snapshots: [
        { accountId: 'a-fixed', snapshotDate: daysAgo(30), amount: 600 },
        { accountId: 'a-other', snapshotDate: daysAgo(30), amount: 400 },
      ],
    });

    const result = await service.getNetWorth(WORKSPACE_ID, { range: '90d' });

    expect(result.byRole).toEqual([
      { key: CapitalRole.INCOME, amount: 600, percent: 60 },
      { key: CapitalRole.DRAIN, amount: 400, percent: 40 },
    ]);
  });

  // Several offsets on purpose: evenly spaced sampling happens to land on some
  // days, so a single offset can pass by luck. Only keeping the extremes of
  // each bucket survives all of them.
  it.each([900, 901, 902, 903, 907])(
    'keeps a one-day crash %i days back visible on a five-year chart',
    async (dipDay: number) => {
      const { service } = createService({
        snapshots: [
          { accountId: 'a-fixed', snapshotDate: daysAgo(1800), amount: 1000 },
          { accountId: 'a-fixed', snapshotDate: daysAgo(dipDay), amount: 300 },
          { accountId: 'a-fixed', snapshotDate: daysAgo(dipDay - 1), amount: 1000 },
        ],
      });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: 'all' });

      expect(Math.min(...result.series.map(point => point.value))).toBe(300);
      expect(result.series.length).toBeLessThanOrEqual(200);
    },
  );

  it('starts the series on the first day of the window and ends it today', async () => {
    const { service } = createService({
      snapshots: [{ accountId: 'a-fixed', snapshotDate: daysAgo(400), amount: 1000 }],
    });

    const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d' });

    expect(result.series[0].date).toBe(daysAgo(30));
    expect(result.series[result.series.length - 1].date).toBe(today());
  });

  it('reports the all-time high on the day it happened, outside the window shown', async () => {
    const { service } = createService({
      snapshots: [
        { accountId: 'a-fixed', snapshotDate: daysAgo(400), amount: 2000 },
        { accountId: 'a-fixed', snapshotDate: daysAgo(399), amount: 1000 },
      ],
    });

    const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d' });

    expect(result.allTimeHigh).toEqual({ value: 2000, date: daysAgo(400) });
    expect(result.current).toBe(1000);
  });

  it('charts the window the user picked instead of a preset', async () => {
    const { service } = createService({
      snapshots: [{ accountId: 'a-fixed', snapshotDate: daysAgo(400), amount: 1000 }],
    });

    const result = await service.getNetWorth(WORKSPACE_ID, {
      from: daysAgo(90),
      to: daysAgo(60),
    });

    expect(result.from).toBe(daysAgo(90));
    expect(result.to).toBe(daysAgo(60));
    expect(result.series[0].date).toBe(daysAgo(90));
    expect(result.series[result.series.length - 1].date).toBe(daysAgo(60));
  });

  it('never charts past today, whatever end date is asked for', async () => {
    const { service } = createService({ cash: { KZT: 100 } });

    const result = await service.getNetWorth(WORKSPACE_ID, { from: daysAgo(10), to: '2099-01-01' });

    expect(result.to).toBe(today());
  });

  it('starts the year-to-date window on the first of January', async () => {
    const { service } = createService({ cash: { KZT: 100 } });

    const result = await service.getNetWorth(WORKSPACE_ID, { range: 'ytd' });

    expect(result.from).toBe(`${today().slice(0, 4)}-01-01`);
  });

  it('carries both sides of each day, not only the net', async () => {
    const { service } = createService({
      snapshots: [
        { accountId: 'a-fixed', snapshotDate: daysAgo(200), amount: 1000 },
        { accountId: 'l-borrowed', snapshotDate: daysAgo(200), amount: 400 },
      ],
      cash: { KZT: 200 },
    });

    const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d' });
    const last = result.series[result.series.length - 1];

    // A net of 800 says nothing about whether the debt is growing.
    expect(last).toEqual({ date: today(), value: 800, assets: 1200, liabilities: 400 });
  });

  it('leaves an excluded line out of the curve, the totals and the allocation', async () => {
    const { service } = createService({
      snapshots: [
        { accountId: 'a-fixed', snapshotDate: daysAgo(30), amount: 9000 },
        { accountId: 'l-borrowed', snapshotDate: daysAgo(30), amount: 400 },
      ],
      cash: { KZT: 1000 },
    });

    const withHouse = await service.getNetWorth(WORKSPACE_ID, { range: '90d' });
    const withoutHouse = await service.getNetWorth(WORKSPACE_ID, {
      range: '90d',
      exclude: ['a-fixed'],
    });

    expect(withHouse.current).toBe(9600);
    // 1000 cash − 400 borrowed: the house is gone from every figure, not just
    // from the curve.
    expect(withoutHouse.current).toBe(600);
    expect(withoutHouse.assetsTotal).toBe(1000);
    expect(withoutHouse.breakdown.map(item => item.code)).toEqual(['ASSET_CASH']);
    expect(withoutHouse.assetLines.map(line => line.code)).toEqual(['ASSET_CASH']);
    expect(withoutHouse.excluded).toEqual(['a-fixed']);
  });

  describe('what made the change', () => {
    const sum = (rows: Array<{ amount: number }>) =>
      round2(rows.reduce((total, row) => total + row.amount, 0));
    const round2 = (value: number) => Math.round(value * 100) / 100;

    it('adds up to the change itself, by line and by cause', async () => {
      const { service } = createService({
        snapshots: [
          { accountId: 'a-fixed', snapshotDate: daysAgo(200), amount: 1000 },
          { accountId: 'a-fixed', snapshotDate: daysAgo(10), amount: 1750 },
          { accountId: 'l-borrowed', snapshotDate: daysAgo(200), amount: 400 },
          { accountId: 'l-borrowed', snapshotDate: daysAgo(5), amount: 250 },
        ],
        cash: { KZT: date => (date >= daysAgo(20) ? 1300 : 1000) },
      });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '90d' });

      expect(sum(result.attribution.byAccount)).toBe(result.change);
      expect(sum(result.attribution.byKind)).toBe(result.change);
      // Paying a debt down raises the number, so the line counts positively.
      const debt = result.attribution.byAccount.find(row => row.code === 'LIABILITY_BORROWED');
      expect(debt?.amount).toBe(150);
    });

    it('names a balance adjustment apart from money, so it is not money kept', async () => {
      // Cash went 1000 → 685: 15 spent and a 300 adjustment down to the bank's balance. A card
      // owed 100 until it was adjusted to the bank's 60, which raises the number by 40.
      const { service } = createService({
        accounts: [
          ...ACCOUNTS,
          {
            id: 'l-debts',
            code: 'LIABILITY_ACCOUNT_DEBTS',
            name: 'Cards and loans',
            accountType: BalanceAccountType.LIABILITY,
          },
        ],
        cash: { KZT: date => (date >= daysAgo(20) ? 685 : 1000) },
        debts: { KZT: date => (date >= daysAgo(20) ? 60 : 100) },
        adjustments: [
          { debt: false, currency: 'KZT', amount: -300 },
          { debt: true, currency: 'KZT', amount: 40 },
        ],
      });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '90d' });

      expect(result.change).toBe(-275);
      const byKind = Object.fromEntries(
        result.attribution.byKind.map(row => [row.kind, row.amount]),
      );
      // Only the 15 spent is money; the rate and the market did nothing.
      expect(byKind).toEqual({ money: -15, adjustment: -260 });
      expect(sum(result.attribution.byKind)).toBe(result.change);
      expect(result.savings.kept).toBe(-15);
    });

    it('tells the rate moving apart from the line moving', async () => {
      const { service } = createService({
        // The same ten euros all window; only the rate moves.
        snapshots: [
          { accountId: 'a-fixed', snapshotDate: daysAgo(200), amount: 10, currency: 'EUR' },
        ],
        rates: {
          EUR: [
            { date: daysAgo(400), rate: 500 },
            { date: today(), rate: 600 },
          ],
        },
      });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '90d' });

      expect(result.change).toBe(1000);
      expect(result.attribution.byKind).toEqual([{ kind: 'fx', amount: 1000 }]);
    });

    it('does not count a held balance as new money when its rate starts mid-window', async () => {
      const { service } = createService({
        snapshots: [
          { accountId: 'a-fixed', snapshotDate: daysAgo(200), amount: 10, currency: 'EUR' },
        ],
        // The provider only starts quoting EUR halfway through the window.
        rates: { EUR: [{ date: daysAgo(30), rate: 500 }] },
      });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '90d' });

      // The same ten euros all window, at the only rate there is: nothing
      // moved, so nothing may be charged to the line or the currency.
      expect(result.series[0].value).toBe(5000);
      expect(result.change).toBe(0);
      expect(result.changePercent).toBe(0);
      expect(result.attribution.byKind).toEqual([]);
      // Counted at the first quote, so nothing was left out to name; the carrying is said.
      expect(result.missingRates).toEqual([]);
      expect(result.missing).toEqual([]);
      expect(result.firstQuoteCarried).toEqual([{ currency: 'EUR', firstQuote: daysAgo(30) }]);
    });

    it('reports no change for foreign cash that sat still before its first rate', async () => {
      const { service } = createService({
        cash: { EUR: 20000 },
        // A new workspace: the first EUR rate was stored three days ago.
        rates: { EUR: [{ date: daysAgo(3), rate: 500 }] },
      });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '90d' });

      expect(result.previous).toBe(20000 * 500);
      expect(result.current).toBe(20000 * 500);
      expect(result.change).toBe(0);
      expect(result.attribution.byKind).toEqual([]);
      expect(result.savings.kept).toBe(0);
      expect(result.missingRates).toEqual([]);
      expect(result.missing).toEqual([]);
      expect(result.firstQuoteCarried).toEqual([{ currency: 'EUR', firstQuote: daysAgo(3) }]);
    });

    it('names nothing for a row before the first rate that is counted at it (#1790)', async () => {
      // ACME Store, ₪40, a hundred days ago; ILS is quoted from sixty days ago.
      const expense = { day: daysAgo(100), amount: -40 };
      const { service } = createService({
        snapshots: [{ accountId: 'a-fixed', snapshotDate: expense.day, amount: 1000 }],
        cash: { ILS: date => (date >= expense.day ? expense.amount : 0) },
        rates: { ILS: [{ date: daysAgo(60), rate: 130 }] },
      });

      for (const range of ['30d', '90d', 'all'] as const) {
        const result = await service.getNetWorth(WORKSPACE_ID, { range });

        expect(result.current).toBe(1000 + expense.amount * 130);
        expect(result.missingRates).toEqual([]);
        expect(result.missing).toEqual([]);
        expect(result.allTimeHighMissing).toEqual([]);
        // Said only where the window shows days before the first quote.
        expect(result.firstQuoteCarried).toEqual(
          range === '30d' ? [] : [{ currency: 'ILS', firstQuote: daysAgo(60) }],
        );
      }
    });

    it('names nothing for an account that held a currency with no rate only before the window', async () => {
      const { service } = createService({
        // Ten euros, emptied a hundred days ago; EUR was never quoted.
        snapshots: [
          { accountId: 'a-fixed', snapshotDate: daysAgo(200), amount: 10, currency: 'EUR' },
          { accountId: 'a-fixed', snapshotDate: daysAgo(100), amount: 0, currency: 'EUR' },
        ],
        cash: { KZT: 500 },
      });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d' });

      expect(result.current).toBe(500);
      expect(result.change).toBe(0);
      expect(result.missingRates).toEqual([]);
      expect(result.missing).toEqual([]);
      // The high is taken over days it could not value: unknown, and the reason is given.
      expect(result.allTimeHigh).toBeNull();
      expect(result.allTimeHighMissing).toEqual([{ currency: 'EUR', firstDay: daysAgo(200) }]);
    });

    it('names a currency from the day it is held without a rate, not from the window start', async () => {
      const { service } = createService({
        // No euros at the start of the window, ten five days ago; EUR was never quoted.
        snapshots: [
          { accountId: 'a-fixed', snapshotDate: daysAgo(200), amount: 0, currency: 'EUR' },
          { accountId: 'a-fixed', snapshotDate: daysAgo(5), amount: 10, currency: 'EUR' },
        ],
        cash: { KZT: 500 },
      });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d' });

      expect(result.current).toBeNull();
      expect(result.missing).toEqual([{ currency: 'EUR', firstDay: daysAgo(5) }]);
      expect(result.attribution.missing).toEqual([]);
      expect(result.allTimeHighMissing).toEqual([]);
    });

    it('names a currency missing before and inside the window once, under the total', async () => {
      const { service } = createService({
        // Ten francs held all along; CHF was never quoted.
        snapshots: [{ accountId: 'a-fixed', snapshotDate: daysAgo(200), amount: 10, currency: 'CHF' }],
      });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d' });

      expect(result.missing).toEqual([{ currency: 'CHF', firstDay: daysAgo(200) }]);
      expect(result.allTimeHighMissing).toEqual([]);
    });

    it('names nothing for a cash row without a rate while cash is taken off the page', async () => {
      const { service } = createService({
        snapshots: [{ accountId: 'a-fixed', snapshotDate: daysAgo(200), amount: 1000 }],
        cash: { KZT: 500 },
        cashLeftOut: { MNT: daysAgo(3) },
      });

      const shown = await service.getNetWorth(WORKSPACE_ID, { range: '30d' });
      const hidden = await service.getNetWorth(WORKSPACE_ID, { range: '30d', exclude: ['a-cash'] });

      expect(shown.current).toBeNull();
      expect(shown.missing).toEqual([{ currency: 'MNT', firstDay: daysAgo(3) }]);
      expect(hidden.current).toBe(1000);
      expect(hidden.change).toBe(0);
      expect(hidden.missingRates).toEqual([]);
      expect(hidden.missing).toEqual([]);
      expect(hidden.allTimeHighMissing).toEqual([]);
    });

    it('names a debt row without a rate beside cash while the debts are taken off (#1984)', async () => {
      const { service } = createService({
        accounts: [
          ...ACCOUNTS,
          {
            id: 'l-debts',
            code: 'LIABILITY_ACCOUNT_DEBTS',
            name: 'Кредитные карты и кредиты',
            accountType: BalanceAccountType.LIABILITY,
            parentId: 'l-borrowed',
          },
        ],
        cash: { KZT: 500 },
        debtsLeftOut: { MNT: daysAgo(3) },
      });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d', exclude: ['l-debts'] });

      // The card may hold money, so cash is unknown, and the page says which rate it needs.
      expect(result.current).toBeNull();
      expect(result.missing).toEqual([{ currency: 'MNT', firstDay: daysAgo(3) }]);
      expect(result.missingRates).toEqual(['MNT']);
    });

    it('dates a gap from the debts alone while cash is taken off the page', async () => {
      const { service } = createService({
        accounts: [
          ...ACCOUNTS,
          {
            id: 'l-debts',
            code: 'LIABILITY_ACCOUNT_DEBTS',
            name: 'Кредитные карты и кредиты',
            accountType: BalanceAccountType.LIABILITY,
            parentId: 'l-borrowed',
          },
        ],
        cashLeftOut: { MNT: daysAgo(20) },
        debtsLeftOut: { MNT: daysAgo(3) },
      });

      const both = await service.getNetWorth(WORKSPACE_ID, { range: '30d' });
      const debtsOnly = await service.getNetWorth(WORKSPACE_ID, {
        range: '30d',
        exclude: ['a-cash'],
      });

      expect(both.missing).toEqual([{ currency: 'MNT', firstDay: daysAgo(20) }]);
      expect(debtsOnly.current).toBeNull();
      expect(debtsOnly.missing).toEqual([{ currency: 'MNT', firstDay: daysAgo(3) }]);
    });

    it('names nothing for a holding added after the window ended', async () => {
      const added = daysAgo(5);
      const { service } = createService({
        snapshots: [{ accountId: 'a-fixed', snapshotDate: daysAgo(200), amount: 1000 }],
        unratedHoldings: { 'a-fixed': { currency: 'MNT', added } },
      });

      const past = await service.getNetWorth(WORKSPACE_ID, { from: daysAgo(70), to: daysAgo(40) });
      const untilAdded = await service.getNetWorth(WORKSPACE_ID, { from: daysAgo(70), to: added });

      expect(past.current).toBe(1000);
      expect(past.change).toBe(0);
      expect(past.missingRates).toEqual([]);
      expect(past.missing).toEqual([]);
      expect(past.allTimeHighMissing).toEqual([]);
      // The day it was added is the first day it leaves unknown.
      expect(untilAdded.current).toBeNull();
      expect(untilAdded.missing).toEqual([{ currency: 'MNT', firstDay: added }]);
    });

    it('values a day before the first quote at the first quote, not a later one', async () => {
      const { service } = createService({
        cash: { EUR: 10 },
        rates: {
          EUR: [
            { date: daysAgo(3), rate: 500 },
            { date: daysAgo(1), rate: 600 },
          ],
        },
      });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d' });

      expect(result.series.find(point => point.date === daysAgo(10))?.value).toBe(5000);
      expect(result.current).toBe(6000);
    });

    it('gives no income while some came in before its first rate, and names the currency', async () => {
      const { service } = createService({
        cash: { EUR: 20000 },
        income: { [daysAgo(20)]: { amount: 100, currency: 'EUR' } },
        rates: { EUR: [{ date: daysAgo(3), rate: 500 }] },
      });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '90d' });

      expect(result.savings.income).toBeNull();
      // Named beside the savings line, from the day the income came in; the total counted EUR.
      expect(result.savings.missing).toEqual([{ currency: 'EUR', firstDay: daysAgo(20) }]);
      expect(result.current).toBe(20000 * 500);
      expect(result.missingRates).toEqual([]);
      expect(result.missing).toEqual([]);
    });

    it('gives no savings rate when income it could not convert came in', async () => {
      const { service } = createService({
        // 1000 KZT and 100 EUR came in; the EUR arrived before its first rate.
        cash: { KZT: date => (date >= daysAgo(20) ? 1600 : 1000), EUR: 100 },
        income: {
          [daysAgo(20)]: { amount: 1000 },
          [daysAgo(10)]: { amount: 100, currency: 'EUR' },
        },
        rates: { EUR: [{ date: daysAgo(3), rate: 500 }] },
      });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '90d' });

      // 1000 alone would read as everything that came in.
      expect(result.savings.income).toBeNull();
      expect(result.savings.kept).toBe(600);
      expect(result.savings.rate).toBeNull();
    });

    it('calls money paid into an investment account a contribution, not a gain', async () => {
      const { service } = createService({
        accounts: [
          {
            id: 'a-cash',
            code: 'ASSET_CASH',
            name: 'Деньги',
            accountType: BalanceAccountType.ASSET,
          },
          {
            id: 'a-broker',
            code: 'CUSTOM_BROKER',
            name: 'Брокер',
            accountType: BalanceAccountType.ASSET,
          },
        ],
        snapshots: [
          { accountId: 'a-broker', snapshotDate: daysAgo(200), amount: 0 },
          { accountId: 'a-broker', snapshotDate: daysAgo(10), amount: 150 },
        ],
        cash: { KZT: date => (date >= daysAgo(10) ? 900 : 1000) },
        contributions: { 'a-broker': { KZT: 100 } },
      });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '90d' });
      const byKind = Object.fromEntries(
        result.attribution.byKind.map(row => [row.kind, row.amount]),
      );

      // 100 left cash and arrived in the account: the household is no richer
      // for it, and only the 50 the market added counts as a gain.
      expect(result.change).toBe(50);
      expect(byKind.money ?? 0).toBe(0);
      expect(byKind.revaluation).toBe(50);
    });

    it('loads the rate of money paid in a currency no line holds (#1790)', async () => {
      // Ten dollars paid into the line at 450; no counted line holds dollars.
      const { service } = createService({
        snapshots: [{ accountId: 'a-fixed', snapshotDate: daysAgo(200), amount: 1000 }],
        contributions: { 'a-fixed': { USD: 10 } },
        rates: { USD: 450 },
      });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d' });

      expect(result.attribution.missing).toEqual([]);
      const byKind = Object.fromEntries(
        result.attribution.byKind.map(row => [row.kind, row.amount]),
      );
      // The line did not move: 4,500 paid in, and the same taken off as revaluation.
      expect(byKind.revaluation).toBe(-4500);
    });

    it('names the currency of a contribution that has no rate beside the split', async () => {
      // A hundred francs paid into the line; CHF was never quoted.
      const { service } = createService({
        snapshots: [{ accountId: 'a-fixed', snapshotDate: daysAgo(200), amount: 1000 }],
        contributions: { 'a-fixed': { CHF: 100 } },
      });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d' });

      // The total counted everything; only the split is unknown, and says why beside it.
      expect(result.current).toBe(1000);
      expect(result.missingRates).toEqual([]);
      expect(result.attribution.byKind.every(row => row.amount === null)).toBe(true);
      // From the window's start: a rate set there reaches every later day.
      expect(result.attribution.missing).toEqual([{ currency: 'CHF', firstDay: result.from }]);
    });

    it('names the line that moved, largest first', async () => {
      const { service } = createService({
        snapshots: [
          { accountId: 'a-fixed', snapshotDate: daysAgo(200), amount: 1000 },
          { accountId: 'a-fixed', snapshotDate: daysAgo(10), amount: 1050 },
        ],
        cash: { KZT: date => (date >= daysAgo(20) ? 1500 : 1000) },
      });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '90d' });

      expect(result.attribution.byAccount.map(row => [row.code, row.amount])).toEqual([
        ['ASSET_CASH', 500],
        ['ASSET_FIXED', 50],
      ]);
    });

    it('says nothing happened when nothing did', async () => {
      const { service } = createService({ cash: { KZT: 1000 } });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '90d' });

      expect(result.change).toBe(0);
      expect(result.attribution.byAccount).toEqual([]);
      expect(result.attribution.byKind).toEqual([]);
    });
  });

  describe('accounts set not to count', () => {
    it('reads cash and both kinds of debt only from the accounts that count', async () => {
      const { service, balanceService } = createService({ cash: { KZT: 100 } });

      await service.getNetWorth(WORKSPACE_ID, { range: '30d' });

      const cashScopes = balanceService.getCashSeries.mock.calls.map((call: unknown[]) => call[2]);
      const debtScopes = balanceService.getDebtSeries.mock.calls.map((call: unknown[]) => call[2]);
      expect(cashScopes).toEqual([NET_WORTH_SCOPE]);
      // Cards and loans in one read: the debts line and its card part.
      expect(debtScopes).toEqual([NET_WORTH_SCOPE]);
    });

    it('says how many accounts are left out', async () => {
      const { service } = createService({ leftOut: ['wallet-held', 'wallet-float'] });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d' });

      expect(result.accountsLeftOut).toBe(2);
    });

    it('does not count income into a left-out account as income', async () => {
      const { service, transactionQueryBuilder } = createService({ leftOut: ['wallet-held'] });

      await service.getNetWorth(WORKSPACE_ID, { range: '30d' });

      expect(transactionQueryBuilder.andWhere).toHaveBeenCalledWith(
        '(transaction.walletId IS NULL OR transaction.walletId <> ALL(:leftOut))',
        { leftOut: ['wallet-held'] },
      );
    });
  });

  describe('savings rate', () => {
    it('is the share of what came in that was still there at the end', async () => {
      const { service } = createService({
        income: { [daysAgo(20)]: { amount: 1000 } },
        // 1000 came in, 600 of it is still here.
        cash: { KZT: date => (date >= daysAgo(20) ? 1600 : 1000) },
      });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '90d' });

      expect(result.savings.income).toBe(1000);
      expect(result.savings.kept).toBe(600);
      expect(result.savings.rate).toBe(60);
    });

    it('says nothing rather than zero when nothing came in', async () => {
      const { service } = createService({ cash: { KZT: 1000 } });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '90d' });

      expect(result.savings).toEqual({ income: 0, kept: 0, rate: null, missing: [] });
    });

    it('counts a month of overspending as a negative rate, not as nothing', async () => {
      const { service } = createService({
        income: { [daysAgo(20)]: { amount: 1000 } },
        cash: { KZT: date => (date >= daysAgo(20) ? 800 : 1000) },
      });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '90d' });

      expect(result.savings.rate).toBe(-20);
    });
  });

  it('starts the all-time chart at the first confirmed transaction', async () => {
    const { service, transactionQueryBuilder } = createService({});

    await service.getNetWorth(WORKSPACE_ID, { range: 'all' });

    expect(transactionQueryBuilder.andWhere).toHaveBeenCalledWith('transaction.isVerified = true');
  });

  it('opens the all-time chart before the first row, on the balances it moved', async () => {
    const first = daysAgo(40);
    const { service, transactionQueryBuilder } = createService({
      cash: { KZT: date => (date >= first ? 800 : 1000) },
    });
    transactionQueryBuilder.getRawOne.mockResolvedValue({ earliest: first });

    const all = await service.getNetWorth(WORKSPACE_ID, { range: 'all' });
    const year = await service.getNetWorth(WORKSPACE_ID, { range: '1y' });

    expect(all.from).toBe(daysAgo(41));
    expect(all.change).toBe(-200);
    expect(all.change).toBe(year.change);
  });

  it('opens the all-time chart on an entered value that precedes every row', async () => {
    const { service, transactionQueryBuilder } = createService({
      snapshots: [{ accountId: 'a-fixed', snapshotDate: daysAgo(60), amount: 500 }],
    });
    transactionQueryBuilder.getRawOne.mockResolvedValue({ earliest: daysAgo(40) });

    const result = await service.getNetWorth(WORKSPACE_ID, { range: 'all' });

    expect(result.from).toBe(daysAgo(60));
  });

  it('starts the year-to-date chart on the first of January', async () => {
    const { service } = createService({});

    const result = await service.getNetWorth(WORKSPACE_ID, { range: 'ytd' });

    const today = new Date().toISOString().split('T')[0];
    expect(result.series[0].date).toBe(`${today.slice(0, 4)}-01-01`);
    expect(result.series[result.series.length - 1].date).toBe(today);
  });

  it('returns a flat zero series for a workspace with nothing in it', async () => {
    const { service } = createService({});

    const result = await service.getNetWorth(WORKSPACE_ID, { range: 'all' });

    expect(result.current).toBe(0);
    expect(result.breakdown).toEqual([]);
    expect(result.series.every(point => point.value === 0)).toBe(true);
  });

  it('measures the same net worth in ounces, each point at its own day', async () => {
    const { service } = createService({
      snapshots: [{ accountId: 'a-fixed', snapshotDate: daysAgo(200), amount: 80_000 }],
      // Gold doubles over the window: the same money is worth half the ounces.
      metalRate: (date: string) => (date < daysAgo(15) ? 2_000 : 4_000),
    });

    const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d' }, undefined, 'XAU' as never);

    expect(result.current).toBe(80_000);
    expect(result.denominated).toMatchObject({ metal: 'XAU', unit: 'ozt' });
    expect(result.denominated?.series[0]?.value).toBe(40);
    expect(result.denominated?.current).toBe(20);
    expect(result.denominated?.change).toBe(-20);
  });

  it('offers no ounce figures at all when no day has a quote', async () => {
    const { service } = createService({
      snapshots: [{ accountId: 'a-fixed', snapshotDate: daysAgo(200), amount: 80_000 }],
      metalRate: () => null,
    });

    const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d' }, undefined, 'XAU' as never);
    expect(result.denominated).toBeNull();
  });

  it('says nothing about metal unless it is asked to', async () => {
    const { service } = createService({
      snapshots: [{ accountId: 'a-fixed', snapshotDate: daysAgo(200), amount: 80_000 }],
      metalRate: 4_000,
    });

    const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d' });
    expect(result.denominated).toBeNull();
  });

  describe('property and vehicles', () => {
    const HOME: AccountSeed[] = [
      { id: 'a-cash', code: 'ASSET_CASH', name: 'Cash', accountType: BalanceAccountType.ASSET },
      { id: 'a-home', code: 'ASSET_REAL_ESTATE', name: 'Real estate', accountType: BalanceAccountType.ASSET },
      { id: 'a-car', code: 'ASSET_VEHICLES', name: 'Vehicles', accountType: BalanceAccountType.ASSET },
      { id: 'l-mortgage', code: 'LIABILITY_MORTGAGE', name: 'Mortgage', accountType: BalanceAccountType.LIABILITY },
      { id: 'l-debts', code: 'LIABILITY_ACCOUNT_DEBTS', name: 'Accounts', accountType: BalanceAccountType.LIABILITY },
    ];
    const home = (patch: Partial<AccountSeed>, others: AccountSeed[] = HOME) =>
      others.map(account => (account.id === 'a-home' ? { ...account, ...patch } : account));
    const flat = 300_000;
    const valued = { accountId: 'a-home', snapshotDate: daysAgo(100), amount: flat };

    it('shows the whole value as equity while nothing is linked', async () => {
      const { service } = createService({ accounts: HOME, snapshots: [valued] });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d' });

      const property = result.properties.find(line => line.accountId === 'a-home');
      expect(property).toMatchObject({ kind: 'real_estate', value: flat, equity: flat, ltv: null, debt: null });
      expect(property?.valuedOn).toBe(daysAgo(100));
      expect(property?.estimated).toBe(false);
    });

    it('puts a linked mortgage line beside the flat without counting it twice', async () => {
      const mortgage = 200_000;
      const { service } = createService({
        accounts: home({ debtAccountId: 'l-mortgage' }),
        snapshots: [valued, { accountId: 'l-mortgage', snapshotDate: daysAgo(100), amount: mortgage }],
      });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d' });

      const property = result.properties.find(line => line.accountId === 'a-home');
      expect(property?.debt).toEqual({
        kind: 'liability',
        id: 'l-mortgage',
        name: 'Mortgage',
        amount: mortgage,
        missing: [],
      });
      expect(property?.equity).toBe(flat - mortgage);
      expect(property?.ltv).toBe(0.6667);
      // The flat is an asset and the mortgage a debt, once each: equity is a view.
      expect(result.assetsTotal).toBe(flat);
      expect(result.liabilitiesTotal).toBe(mortgage);
      expect(result.current).toBe(flat - mortgage);
    });

    it('reads a linked loan account at what it owes, in the workspace currency', async () => {
      const owed = 150_000;
      const { service, propertyService } = createService({
        accounts: home({ debtWalletId: 'w-loan' }),
        snapshots: [valued],
        debts: { KZT: owed },
        walletDebts: { 'w-loan': { name: 'ACME Bank mortgage', owed: { KZT: owed } } },
      });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d' });

      expect(propertyService.linkedWalletDebts).toHaveBeenCalledWith(WORKSPACE_ID, ['w-loan'], today());
      const property = result.properties.find(line => line.accountId === 'a-home');
      expect(property).toMatchObject({ equity: flat - owed, ltv: 0.5 });
      expect(property?.debt).toMatchObject({ kind: 'wallet', id: 'w-loan', amount: owed });
      expect(result.current).toBe(flat - owed);
    });

    it('loads the rate of a loan in a currency nothing counted holds (#1790)', async () => {
      // A mortgage of $1,000 at 450 to the workspace currency; no counted line holds dollars.
      const owed = { USD: 1000 };
      const { service, exchangeRates } = createService({
        accounts: home({ debtWalletId: 'w-loan' }),
        snapshots: [valued],
        walletDebts: { 'w-loan': { name: 'ACME Bank mortgage', owed } },
        rates: { USD: 450 },
      });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d' });

      const property = result.properties.find(line => line.accountId === 'a-home');
      expect(exchangeRates.getRateCurve).toHaveBeenCalledWith(
        'USD',
        'KZT',
        expect.any(String),
        today(),
        WORKSPACE_ID,
      );
      expect(property?.debt).toMatchObject({ amount: owed.USD * 450, missing: [] });
      expect(property?.equity).toBe(flat - owed.USD * 450);
    });

    it('names a loan without any rate beside its property, not under the total', async () => {
      const { service } = createService({
        accounts: home({ debtWalletId: 'w-loan' }),
        snapshots: [valued],
        walletDebts: { 'w-loan': { name: 'ACME Bank mortgage', owed: { CHF: 1000 } } },
      });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d' });

      const property = result.properties.find(line => line.accountId === 'a-home');
      expect(property?.equity).toBeNull();
      expect(property?.debt?.missing).toEqual([{ currency: 'CHF', firstDay: today() }]);
      expect(result.missingRates).toEqual([]);
    });

    it('owes nothing on a closed loan account', async () => {
      const { service } = createService({
        accounts: home({ debtWalletId: 'w-loan' }),
        snapshots: [valued],
        walletDebts: { 'w-loan': { name: 'ACME Bank mortgage', owed: null } },
      });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d' });

      const property = result.properties.find(line => line.accountId === 'a-home');
      expect(property).toMatchObject({ equity: flat, ltv: 0 });
    });

    it('shows negative equity when more is owed than the flat is worth', async () => {
      const mortgage = 400_000;
      const { service } = createService({
        accounts: home({ debtAccountId: 'l-mortgage' }),
        snapshots: [valued, { accountId: 'l-mortgage', snapshotDate: daysAgo(100), amount: mortgage }],
      });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d' });

      const property = result.properties.find(line => line.accountId === 'a-home');
      expect(property).toMatchObject({ equity: flat - mortgage, ltv: 1.3333 });
    });

    it('depreciates a vehicle from its last valuation and marks the value estimated', async () => {
      const car = 10_000;
      const accounts = HOME.map(account =>
        account.id === 'a-car' ? { ...account, depreciationRate: '20.00' } : account,
      );
      const { service } = createService({
        accounts,
        snapshots: [{ accountId: 'a-car', snapshotDate: daysAgo(365), amount: car }],
      });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d' });

      const vehicle = result.properties.find(line => line.accountId === 'a-car');
      expect(vehicle).toMatchObject({ kind: 'vehicle', value: 8000, estimated: true, depreciationRate: 20 });
      expect(vehicle?.valuedOn).toBe(daysAgo(365));
      // The total counts the estimate, and so does every day of the curve.
      expect(result.assetsTotal).toBe(8000);
      expect(result.series[0].assets).toBe(Math.round(car * 0.8 ** (335 / 365) * 100) / 100);
    });

    it('starts again from a new valuation and leaves the days before it as they were', async () => {
      const accounts = HOME.map(account =>
        account.id === 'a-car' ? { ...account, depreciationRate: '20.00' } : account,
      );
      const { service } = createService({
        accounts,
        snapshots: [
          { accountId: 'a-car', snapshotDate: daysAgo(365), amount: 10_000 },
          { accountId: 'a-car', snapshotDate: daysAgo(10), amount: 9_000 },
        ],
      });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d' });

      const vehicle = result.properties.find(line => line.accountId === 'a-car');
      expect(vehicle?.valuedOn).toBe(daysAgo(10));
      expect(vehicle?.value).toBe(Math.round(9_000 * 0.8 ** (10 / 365) * 100) / 100);
      expect(result.series[0].assets).toBe(Math.round(10_000 * 0.8 ** (335 / 365) * 100) / 100);
    });

    it('keeps the entered value of a vehicle that does not depreciate', async () => {
      const { service } = createService({
        accounts: HOME,
        snapshots: [{ accountId: 'a-car', snapshotDate: daysAgo(365), amount: 10_000 }],
      });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d' });

      const vehicle = result.properties.find(line => line.accountId === 'a-car');
      expect(vehicle).toMatchObject({ value: 10_000, estimated: false });
    });

    it('leaves out a property taken off the page', async () => {
      const { service } = createService({ accounts: HOME, snapshots: [valued] });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d', exclude: ['a-home'] });

      expect(result.properties.map(line => line.accountId)).toEqual(['a-car']);
    });

    it('subtracts no linked mortgage line taken off the page', async () => {
      const { service } = createService({
        accounts: home({ debtAccountId: 'l-mortgage' }),
        snapshots: [valued, { accountId: 'l-mortgage', snapshotDate: daysAgo(100), amount: 200_000 }],
      });

      const result = await service.getNetWorth(WORKSPACE_ID, { range: '30d', exclude: ['l-mortgage'] });

      const property = result.properties.find(line => line.accountId === 'a-home');
      expect(result.liabilitiesTotal).toBe(0);
      expect(property).toMatchObject({ debt: null, equity: flat, ltv: null });
    });
  });
});
