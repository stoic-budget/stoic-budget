import type { Mock } from 'vitest';
import { InvestmentFlowsService } from '@/modules/investments/investment-flows.service';

function queryBuilder(rows: unknown[]) {
  const qb: Record<string, Mock> = {};
  for (const method of [
    'select',
    'addSelect',
    'where',
    'andWhere',
    'innerJoin',
    'groupBy',
    'addGroupBy',
    'orderBy',
  ]) {
    qb[method] = vi.fn(() => qb);
  }
  qb.getRawMany = vi.fn(async () => rows);
  return qb;
}

const linked = (accountId: string, type: 'expense' | 'income', pairKind: string | null) => ({
  accountId,
  date: '2025-01-05',
  currency: 'USD',
  type,
  pairKind,
  debit: type === 'expense' ? '500' : '0',
  credit: type === 'income' ? '20' : '0',
  earned: type === 'income' ? '20' : '0',
});

const trade = (
  accountId: string,
  kind: string,
  gross: string,
  fee = '0',
  amount = null as string | null,
  assetClass = 'stock',
) => ({
  accountId,
  kind,
  date: '2025-02-01',
  currency: 'USD',
  gross,
  fee,
  amount,
  assetClass,
});

function service(transactions: unknown[], trades: unknown[], workspaceCurrency: string | null = null) {
  return new InvestmentFlowsService(
    {} as never,
    { createQueryBuilder: vi.fn(() => queryBuilder(transactions)) } as never,
    { workspaceCurrency: async () => workspaceCurrency } as never,
    { createQueryBuilder: vi.fn(() => queryBuilder(trades)) } as never,
  );
}

describe('InvestmentFlowsService with trades', () => {
  it('reads the money in and out of a trades-only account from its trades', async () => {
    const flows = await service(
      [],
      [
        trade('acc-b', 'buy', '1000', '5'),
        trade('acc-b', 'sell', '300', '2'),
        trade('acc-b', 'transfer_in', '200'),
        trade('acc-b', 'dividend', '0', '1', '10'),
        trade('acc-b', 'split', '0'),
      ],
    ).loadFlows('ws-1', ['acc-b']);
    expect(flows.map(flow => [flow.kind, flow.amount])).toEqual([
      ['contribution', 1005],
      ['withdrawal', 298],
      ['contribution', 200],
      ['income', 9],
    ]);
  });

  it('lets linked bank rows speak for an account, so a buy is not counted twice', async () => {
    const flows = await service(
      [linked('acc-a', 'expense', 'investment')],
      [
        trade('acc-a', 'buy', '500'),
        trade('acc-a', 'dividend', '0', '0', '7'),
        trade('acc-b', 'buy', '100'),
      ],
    ).loadFlows('ws-1', ['acc-a', 'acc-b']);
    expect(flows.map(flow => [flow.accountId, flow.kind, flow.amount, flow.fromTrades ?? false])).toEqual([
      ['acc-a', 'contribution', 500, false],
      // No dividend is linked for acc-a, so the trade's one counts.
      ['acc-a', 'income', 7, true],
      ['acc-b', 'contribution', 100, true],
    ]);
  });

  it('keeps units moved in or out of an account whose contributions are linked bank rows (#2062)', async () => {
    const paidIn = 500;
    const movedIn = 300;
    const movedOut = 120;
    const flows = await service(
      [linked('acc-a', 'expense', 'investment')],
      [
        trade('acc-a', 'buy', String(paidIn)),
        // Shares brought in from another broker and sent on to another: no bank row moved for them.
        trade('acc-a', 'transfer_in', String(movedIn)),
        trade('acc-a', 'transfer_out', String(movedOut)),
      ],
    ).loadFlows('ws-1', ['acc-a']);
    expect(flows.map(flow => [flow.kind, flow.amount, flow.fromTrades ?? false])).toEqual([
      ['contribution', paidIn, false],
      ['contribution', movedIn, true],
      ['withdrawal', movedOut, true],
    ]);
  });

  it('leaves cash moved in or out of such an account to its linked bank rows (#2062)', async () => {
    const paidIn = 500;
    const flows = await service(
      [linked('acc-a', 'expense', 'investment')],
      [
        // A broker statement books the top-up and the cash side of a buy as cash transfers.
        trade('acc-a', 'transfer_in', String(paidIn), '0', null, 'cash'),
        trade('acc-a', 'transfer_out', '400', '0', null, 'cash'),
        trade('acc-a', 'buy', '400'),
      ],
    ).loadFlows('ws-1', ['acc-a']);
    expect(flows.map(flow => [flow.kind, flow.amount, flow.fromTrades ?? false])).toEqual([
      ['contribution', paidIn, false],
    ]);
  });

  it('attributes a trades-only account its net buys inside the window', async () => {
    const byAccount = await service(
      [],
      [trade('acc-b', 'buy', '1000'), trade('acc-b', 'sell', '400'), trade('acc-b', 'dividend', '0', '0', '5')],
    ).contributionsBetween('ws-1', '2025-01-31', '2025-02-28');
    expect(byAccount.get('acc-b')?.get('USD')).toBe(600);
    const outside = await service([], [trade('acc-b', 'buy', '1000')]).contributionsBetween(
      'ws-1',
      '2025-02-01',
      '2025-02-28',
    );
    // The window opens after its first day, as for linked rows.
    expect(outside.get('acc-b')).toBeUndefined();
  });

  it('keeps a linked dividend and drops the trade one for the same account', async () => {
    const flows = await service(
      [linked('acc-a', 'income', null)],
      [trade('acc-a', 'dividend', '0', '0', '20'), trade('acc-a', 'buy', '50')],
    ).loadFlows('ws-1', ['acc-a']);
    expect(flows.map(flow => [flow.kind, flow.fromTrades ?? false])).toEqual([
      ['income', false],
      ['contribution', true],
    ]);
  });

  it('reads a row with no currency as the workspace currency, not the installation default', async () => {
    const before = process.env.DEFAULT_CURRENCY;
    process.env.DEFAULT_CURRENCY = 'JPY';
    try {
      const noCurrency = { ...linked('acc-a', 'income', null), currency: null };
      const noTradeCurrency = { ...trade('acc-b', 'buy', '100'), currency: null };
      const flows = await service([noCurrency], [noTradeCurrency], 'KZT').loadFlows('ws-1', [
        'acc-a',
        'acc-b',
      ]);
      expect(flows.map(flow => flow.currency)).toEqual(['KZT', 'KZT']);
    } finally {
      if (before === undefined) delete process.env.DEFAULT_CURRENCY;
      else process.env.DEFAULT_CURRENCY = before;
    }
  });
});

describe('InvestmentFlowsService.valueFlows without a rate', () => {
  it('marks the flow that has no rate, and names its currency', async () => {
    const rates = {
      getRateCurve: async (from: string) =>
        from === 'USD' ? [{ date: '2025-01-01', rate: 2 }] : [],
    };
    const flows = new InvestmentFlowsService({} as never, {} as never, rates as never, {} as never);
    const flow = { accountId: 'acc-a', date: '2025-01-05', kind: 'contribution' as const };

    const valued = await flows.valueFlows(
      'ws-1',
      [
        { ...flow, amount: 100, currency: 'USD' },
        { ...flow, amount: 500, currency: 'XTS' },
        { ...flow, amount: 0, currency: 'XTS' },
      ],
      'EUR',
    );

    expect(valued.flows.map(item => [item.value, item.unrated])).toEqual([
      [200, false],
      [0, true],
      // Nothing moved: there is nothing to convert.
      [0, false],
    ]);
    expect(valued.missing).toEqual(['XTS']);
  });
});
