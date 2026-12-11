import type { Mock } from 'vitest';
import { countedSql } from '@/common/utils/counted-transactions.util';
import { BalanceAccountKind } from '@/entities/balance-account.entity';
import { InvestmentFlowsService } from '@/modules/investments/investment-flows.service';
import { InvestmentsService } from '@/modules/investments/investments.service';

type Row = {
  accountId: string;
  date: string;
  currency: string;
  type: 'income' | 'expense';
  pairKind: 'investment' | 'transfer' | null;
  debit: string;
  credit: string;
  earned: string;
};

function queryBuilder(rows: Row[] = []) {
  const qb: Record<string, Mock> = {};
  for (const method of [
    'select',
    'addSelect',
    'where',
    'andWhere',
    'groupBy',
    'addGroupBy',
    'orderBy',
  ]) {
    qb[method] = vi.fn(() => qb);
  }
  qb.getRawMany = vi.fn(async () => rows);
  return qb;
}

function createService(
  options: {
    rows?: Row[];
    /** Rate to EUR by currency and day; absent means no rate. */
    rates?: Record<string, Array<{ date: string; rate: number }>>;
    accounts?: Array<{ id: string; name: string }>;
    holdings?: Array<Record<string, unknown>>;
  } = {},
) {
  const qb = queryBuilder(options.rows);
  const transactionRepository = { createQueryBuilder: vi.fn(() => qb) };
  const exchangeRates = {
    getRateCurve: vi.fn(async (from: string) => options.rates?.[from] ?? []),
    getRateOrNull: vi.fn(async () => null),
    workspaceCurrency: vi.fn(async () => null),
  };
  const accountRepository = {
    find: vi.fn(async () =>
      (options.accounts ?? []).map(account => ({
        ...account,
        accountKind: BalanceAccountKind.INVESTMENT,
      })),
    ),
  };
  const flows = new InvestmentFlowsService(
    accountRepository as never,
    transactionRepository as never,
    exchangeRates as never,
  );
  const service = new InvestmentsService(
    accountRepository as never,
    { find: vi.fn(async () => options.holdings ?? []) } as never,
    transactionRepository as never,
    { findOne: vi.fn(async () => ({ currency: 'EUR' })) } as never,
    { seedDefaultAccounts: vi.fn(async () => undefined) } as never,
    exchangeRates as never,
    {} as never,
    flows,
  );
  return { service, flows, qb };
}

const row = (overrides: Partial<Row>): Row => ({
  accountId: 'account-1',
  date: '2026-03-01',
  currency: 'EUR',
  type: 'expense',
  pairKind: 'investment',
  debit: '0',
  credit: '0',
  earned: overrides.credit ?? '0',
  ...overrides,
});

describe('InvestmentsService flows', () => {
  it('counts only confirmed rows', async () => {
    const { flows, qb } = createService();

    await flows.loadFlows('ws-1', ['account-1']);

    expect(qb.andWhere).toHaveBeenCalledWith(countedSql('t'));
  });

  it('tells a contribution, a withdrawal and a dividend apart', async () => {
    const { flows: createFlows } = createService({
      rows: [
        row({ type: 'expense', pairKind: 'investment', debit: '1000' }),
        row({ type: 'income', pairKind: 'investment', credit: '300', date: '2026-04-01' }),
        row({ type: 'income', pairKind: null, credit: '25', date: '2026-05-01' }),
      ],
    });

    const loaded = await createFlows.loadFlows('ws-1', ['account-1']);

    expect(loaded.map(flow => [flow.kind, flow.amount, flow.date])).toEqual([
      ['contribution', 1000, '2026-03-01'],
      ['withdrawal', 300, '2026-04-01'],
      ['income', 25, '2026-05-01'],
    ]);
  });

  it('values each flow at the rate of its own day, and names a currency it cannot value', async () => {
    const { flows: flowsService } = createService({
      rates: {
        USD: [
          { date: '2024-01-10', rate: 0.9 },
          { date: '2026-01-10', rate: 0.8 },
        ],
      },
    });

    const { flows, missing } = await flowsService.valueFlows(
      'ws-1',
      [
        { accountId: 'a', date: '2024-01-10', amount: 100, currency: 'USD', kind: 'contribution' },
        { accountId: 'a', date: '2026-01-10', amount: 100, currency: 'USD', kind: 'contribution' },
        { accountId: 'a', date: '2026-01-10', amount: 100, currency: 'XYZ', kind: 'contribution' },
      ],
      'EUR',
    );

    expect(flows.map(flow => flow.value)).toEqual([90, 80, 0]);
    expect(missing).toEqual(['XYZ']);
  });

  it('counts a withdrawal against what is invested and a dividend as gain', async () => {
    const { service } = createService({
      accounts: [{ id: 'account-1', name: 'Broker' }],
      rows: [
        row({ type: 'expense', pairKind: 'investment', debit: '1000' }),
        row({ type: 'income', pairKind: 'investment', credit: '300' }),
        row({ type: 'income', pairKind: null, credit: '25' }),
      ],
    });

    const [account] = await service.listAccounts('ws-1');

    // No holdings: the account is worth nothing, so 700 still in it is lost.
    expect(account).toMatchObject({
      value: 0,
      contributed: 1000,
      withdrawn: 300,
      income: 25,
      netInvested: 700,
      gain: -675,
    });
  });
});

describe('InvestmentsService account gain with a holding that has no rate (#1218)', () => {
  it('has no gain to state, rather than losing what was paid into the holding', async () => {
    const { service } = createService({
      accounts: [{ id: 'account-1', name: 'Broker' }],
      rows: [row({ type: 'expense', pairKind: 'investment', debit: '1000' })],
      holdings: [
        {
          id: 'h1',
          workspaceId: 'ws-1',
          accountId: 'account-1',
          name: 'Example Fund',
          assetClass: 'stock',
          quantity: '2',
          price: '100',
          priceCurrency: 'JPY',
          priceSource: 'manual',
          createdAt: new Date(),
        },
      ],
    });

    const [account] = await service.listAccounts('ws-1');

    expect(account.holdings[0].noRate).toBe(true);
    // The others would be a part of the account, not its value.
    expect(account.value).toBeNull();
    expect(account.gain).toBeNull();
    expect(account.contributed).toBe(1000);
  });
});

describe('InvestmentsService snapshots', () => {
  function serviceWith(rate: number | null) {
    const holding = {
      id: 'holding-1',
      workspaceId: 'ws-1',
      accountId: 'account-1',
      quantity: '2',
      price: '100',
      priceCurrency: 'USD',
    };
    const updateSnapshot = vi.fn(async () => undefined);
    const service = new InvestmentsService(
      {} as never,
      { find: vi.fn(async () => [holding]) } as never,
      {} as never,
      { findOne: vi.fn(async () => ({ currency: 'EUR' })) } as never,
      { updateSnapshot } as never,
      { getRateOrNull: vi.fn(async () => rate) } as never,
      {} as never,
      {} as never,
    );
    vi.spyOn((service as never as { logger: { warn: () => void } }).logger, 'warn').mockImplementation(
      () => undefined,
    );
    return { service, updateSnapshot };
  }

  it('writes the value converted at the known rate', async () => {
    const { service, updateSnapshot } = serviceWith(0.5);
    await service.writeSnapshot(null, 'ws-1', 'account-1');
    expect(updateSnapshot).toHaveBeenCalledWith(null, 'ws-1', {
      accountId: 'account-1',
      amount: 100,
      currency: 'EUR',
    });
  });

  it('keeps the last snapshot rather than writing a zero when no rate is known', async () => {
    const { service, updateSnapshot } = serviceWith(null);
    await service.writeSnapshot(null, 'ws-1', 'account-1');
    expect(updateSnapshot).not.toHaveBeenCalled();
  });
});

describe('InvestmentsService refreshPrices', () => {
  it('rewrites every account at today\'s rate, even when no quote came back (#696)', async () => {
    const holdings = [
      { id: 'h-1', workspaceId: 'ws-1', accountId: 'broker', symbol: 'ACME.US', quantity: '2', price: '100', priceCurrency: 'USD' },
      { id: 'h-2', workspaceId: 'ws-1', accountId: 'pension', symbol: null, quantity: '1', price: '50', priceCurrency: 'USD' },
    ];
    const updateSnapshot = vi.fn(async () => undefined);
    const service = new InvestmentsService(
      {} as never,
      {
        find: vi.fn(async ({ where }: { where: { accountId?: string } }) =>
          holdings.filter(holding => !where.accountId || holding.accountId === where.accountId),
        ),
        save: vi.fn(),
      } as never,
      {} as never,
      { findOne: vi.fn(async () => ({ currency: 'EUR' })) } as never,
      { updateSnapshot } as never,
      // The dollar moved since the last snapshot; the quote source is down.
      { getRateOrNull: vi.fn(async () => 0.9) } as never,
      { getPrices: vi.fn(async () => new Map()) } as never,
      {} as never,
    );

    await expect(service.refreshPrices(null, 'ws-1')).resolves.toEqual({ updated: 0, asked: 1 });

    expect(updateSnapshot).toHaveBeenCalledWith(null, 'ws-1', { accountId: 'broker', amount: 180, currency: 'EUR' });
    expect(updateSnapshot).toHaveBeenCalledWith(null, 'ws-1', { accountId: 'pension', amount: 45, currency: 'EUR' });
  });
});

describe('InvestmentsService refreshPrices and accounts that cannot move', () => {
  it('writes no daily snapshot for an account priced by hand in the workspace currency (#696 review)', async () => {
    const holdings = [
      { id: 'h-1', workspaceId: 'ws-1', accountId: 'broker', symbol: 'ACME.US', quantity: '2', price: '100', priceCurrency: 'EUR' },
      { id: 'h-2', workspaceId: 'ws-1', accountId: 'pension', symbol: null, quantity: '1', price: '50', priceCurrency: 'EUR' },
      { id: 'h-3', workspaceId: 'ws-1', accountId: 'savings', symbol: null, quantity: '1', price: '50', priceCurrency: 'USD' },
    ];
    const updateSnapshot = vi.fn(async () => undefined);
    const service = new InvestmentsService(
      {} as never,
      {
        find: vi.fn(async ({ where }: { where: { accountId?: string } }) =>
          holdings.filter(holding => !where.accountId || holding.accountId === where.accountId),
        ),
        save: vi.fn(),
      } as never,
      {} as never,
      { findOne: vi.fn(async () => ({ currency: 'EUR' })) } as never,
      { updateSnapshot } as never,
      { getRateOrNull: vi.fn(async () => 0.9) } as never,
      {
        getPrices: vi.fn(
          async () => new Map([['ACME.US', { symbol: 'ACME.US', price: 7, currency: 'EUR', at: new Date() }]]),
        ),
      } as never,
      {} as never,
    );

    await expect(service.refreshPrices(null, 'ws-1')).resolves.toEqual({ updated: 1, asked: 1 });

    // A new quote, and a dollar price whose rate moves, are rewritten; a hand-typed euro price cannot have moved.
    const accounts = updateSnapshot.mock.calls.map(call => ((call as unknown[])[2] as { accountId: string }).accountId);
    expect(accounts.sort()).toEqual(['broker', 'savings']);
  });
});

describe('InvestmentsService refreshPrices and the metals account', () => {
  it('leaves the metal lots\' account to the metal job (#696 review)', async () => {
    const holdings = [
      { id: 'h-1', workspaceId: 'ws-1', accountId: 'broker', symbol: 'ACME.US', metal: null, quantity: '2', price: '100', priceCurrency: 'EUR' },
      { id: 'lot-1', workspaceId: 'ws-1', accountId: 'vault', symbol: null, metal: 'XAU', quantity: '1', unitWeight: '1', weightUnit: 'ozt', purity: '1', price: '2000', priceCurrency: 'EUR' },
    ];
    const updateSnapshot = vi.fn(async () => undefined);
    const service = new InvestmentsService(
      {} as never,
      {
        // Honours the filters a real query would: the account, and `metal IS NULL`.
        find: vi.fn(async ({ where }: { where: { accountId?: string; metal?: { type?: string } } }) =>
          holdings.filter(
            holding =>
              (!where.accountId || holding.accountId === where.accountId) &&
              (where.metal?.type !== 'isNull' || holding.metal === null),
          ),
        ),
        save: vi.fn(),
      } as never,
      {} as never,
      { findOne: vi.fn(async () => ({ currency: 'EUR' })) } as never,
      { updateSnapshot } as never,
      { getRateOrNull: vi.fn(async () => 1) } as never,
      { getPrices: vi.fn(async () => new Map()) } as never,
      {} as never,
    );

    await service.refreshPrices(null, 'ws-1');

    const accounts = updateSnapshot.mock.calls.map(call => (call as unknown[])[2] as { accountId: string });
    expect(accounts.map(account => account.accountId)).not.toContain('vault');
  });
});

describe('InvestmentsService contributionsBetween', () => {
  it('nets withdrawals against contributions and leaves dividends out', async () => {
    const { flows, qb } = createService();

    await flows.contributionsBetween('ws-1', '2026-01-01', '2026-02-01');

    expect(qb.andWhere).toHaveBeenCalledWith('t.transfer_pair_kind = :kind', {
      kind: 'investment',
    });
    expect(qb.andWhere).toHaveBeenCalledWith(countedSql('t'));
    expect(qb.addSelect).toHaveBeenCalledWith(
      'COALESCE(SUM(COALESCE(t.debit, 0) - COALESCE(t.credit, 0)), 0)',
      'total',
    );
  });
});

describe('InvestmentFlowsService links', () => {
  function linkService(transaction: Record<string, unknown>) {
    const transactionRepository = {
      findOne: vi.fn(async () => transaction),
      save: vi.fn(async (saved: unknown) => saved),
    };
    const accountRepository = {
      findOne: vi.fn(async () => ({ id: 'account-1', accountKind: 'investment' })),
    };
    const service = new InvestmentFlowsService(
      accountRepository as never,
      transactionRepository as never,
      {} as never,
    );
    return service;
  }

  const unlinked = () => ({
    id: 'tx-1',
    investmentAccountId: null,
    transferPairId: null,
    transferPairSource: null,
    transferPairKind: null,
  });

  it('pairs a withdrawal like a contribution, so it leaves the income figures', async () => {
    const service = linkService({ ...unlinked(), transactionType: 'income' });

    const saved = await service.linkContribution('ws', 'tx-1', 'account-1', 'withdrawal');

    expect(saved).toMatchObject({
      investmentAccountId: 'account-1',
      transferPairId: 'tx-1',
      transferPairKind: 'investment',
    });
  });

  it('links a dividend without a pair, so it keeps counting as income', async () => {
    const service = linkService({ ...unlinked(), transactionType: 'income' });

    const saved = await service.linkContribution('ws', 'tx-1', 'account-1', 'income');

    expect(saved).toMatchObject({
      investmentAccountId: 'account-1',
      transferPairId: null,
      transferPairKind: null,
    });
  });

  it('turns a withdrawal into a dividend by dropping its pair', async () => {
    const service = linkService({
      id: 'tx-1',
      transactionType: 'income',
      investmentAccountId: 'account-1',
      transferPairId: 'tx-1',
      transferPairSource: 'manual',
      transferPairKind: 'investment',
    });

    const saved = await service.linkContribution('ws', 'tx-1', 'account-1', 'income');

    expect(saved).toMatchObject({ transferPairId: null, transferPairKind: null });
  });

  it('asks an income row what it is, and refuses to call an expense anything but a contribution', async () => {
    await expect(
      linkService({ ...unlinked(), transactionType: 'income' }).linkContribution(
        'ws',
        'tx-1',
        'account-1',
      ),
    ).rejects.toThrow('withdrawal or a dividend');
    await expect(
      linkService({ ...unlinked(), transactionType: 'expense' }).linkContribution(
        'ws',
        'tx-1',
        'account-1',
        'income',
      ),
    ).rejects.toThrow('only be a contribution');
  });

  it('unlinks a dividend without touching a pair it never had', async () => {
    const service = linkService({
      id: 'tx-1',
      transactionType: 'income',
      investmentAccountId: 'account-1',
      transferPairId: null,
      transferPairKind: null,
    });

    const saved = await service.unlinkContribution('ws', 'tx-1');

    expect(saved).toMatchObject({ investmentAccountId: null, transferPairId: null });
  });

  it('leaves another kind of pair alone when unlinking', async () => {
    const service = linkService({
      id: 'tx-1',
      transactionType: 'income',
      investmentAccountId: null,
      transferPairId: 'tx-2',
      transferPairKind: 'transfer',
    });

    await expect(service.unlinkContribution('ws', 'tx-1')).rejects.toThrow('not a contribution');
  });
});

describe('InvestmentsService addHolding currency', () => {
  it('prices a holding with no price currency in the workspace currency, not the installation default', async () => {
    const before = process.env.DEFAULT_CURRENCY;
    process.env.DEFAULT_CURRENCY = 'JPY';
    try {
      const create = vi.fn((row: object) => row);
      const service = Object.assign(Object.create(InvestmentsService.prototype), {
        requireAccount: async () => undefined,
        holdingRepository: { create, save: async (row: object) => ({ ...row, id: 'h-1' }) },
        workspaceCurrency: async () => 'KZT',
        writeSnapshot: async () => undefined,
        requireHolding: async (_ws: string, id: string) => ({ id }),
        view: () => ({}),
      }) as InvestmentsService;

      await service.addHolding('user-1', 'ws-1', 'account-1', { name: 'ACME Fund', price: 5 } as never);

      expect(create).toHaveBeenCalledWith(expect.objectContaining({ priceCurrency: 'KZT' }));
    } finally {
      if (before === undefined) delete process.env.DEFAULT_CURRENCY;
      else process.env.DEFAULT_CURRENCY = before;
    }
  });
});
