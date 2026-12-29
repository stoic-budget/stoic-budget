import { spendingSideSql } from '../../../../src/common/utils/counted-transactions.util';
import { ForecastService } from '../../../../src/modules/forecast/forecast.service';
import { addDays, formatDateOnly } from '../../../../src/modules/forecast/forecast.engine';
import {
  incomeHistory,
  pendingEvents,
} from '../../../../src/modules/forecast/forecast-transactions';

/**
 * A query builder that keeps TypeORM's where semantics: `where()` replaces
 * every condition set before it, `andWhere()` adds one. A filter added before
 * `where()` is lost, exactly as in TypeORM.
 */
function recordingQuery(result: unknown) {
  const conditions: string[] = [];
  const query: any = {
    conditions,
    getRawMany: vi.fn(async () => result),
    getRawOne: vi.fn(async () => result),
  };
  for (const method of [
    'innerJoin',
    'select',
    'addSelect',
    'setParameters',
    'groupBy',
    'addGroupBy',
    'orderBy',
  ]) {
    query[method] = vi.fn(() => query);
  }
  query.where = vi.fn((sql: string) => {
    conditions.splice(0, conditions.length, sql);
    return query;
  });
  query.andWhere = vi.fn((sql: string) => {
    conditions.push(sql);
    return query;
  });
  return query;
}

describe('ForecastService history', () => {
  const build = () => {
    const queries: any[] = [];
    const transactionRepository = {
      createQueryBuilder: vi.fn(() => {
        const query = recordingQuery(queries.length === 1 ? { first: null } : []);
        queries.push(query);
        return query;
      }),
    };
    const service = new ForecastService(
      transactionRepository as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { getRateOrNull: vi.fn(async () => 1) } as any,
    );
    return { service, queries };
  };

  it('averages income and expense over confirmed transactions only', async () => {
    const { service, queries } = build();

    await (service as any).monthlyHistory('ws-1', 'EUR', new Date('2026-10-04'));

    const [history, earliest] = queries;
    expect(history.conditions).toContain('t.isVerified = true');
    expect(history.conditions).toContain('t.workspaceId = :workspaceId');
    expect(earliest.conditions).toContain('t.isVerified = true');
  });

  it('learns recurring income from confirmed transactions only', async () => {
    const { service, queries } = build();

    await incomeHistory((service as any).transactionRepository, 'ws-1', new Date('2026-10-04'), null);

    expect(queries[0].conditions).toContain('t.isVerified = true');
    expect(queries[0].conditions).toContain('t.workspaceId = :workspaceId');
  });
});

describe('ForecastService pending rows', () => {
  const repositoryWith = (rows: unknown[]) => {
    const query = recordingQuery(rows);
    return { query, repository: { createQueryBuilder: vi.fn(() => query) } as any };
  };
  const asIs = async (amount: number) => amount;

  it('places each pending row on today as money already gone or come', async () => {
    const { repository } = repositoryWith([
      { id: 'p-1', label: 'ACME Store - Wireless Buds', currency: 'EUR', type: 'expense', amount: '15.00' },
      { id: 'p-2', label: 'ACME Refunds', currency: 'EUR', type: 'income', amount: '4.50' },
    ]);

    const events = await pendingEvents(repository, 'ws-1', '2026-10-04', null, asIs);

    expect(events).toEqual([
      { date: '2026-10-04', label: 'ACME Store - Wireless Buds', amount: -15, kind: 'pending', sourceId: 'p-1' },
      { date: '2026-10-04', label: 'ACME Refunds', amount: 4.5, kind: 'pending', sourceId: 'p-2' },
    ]);
  });

  it('reads only pending rows of the workspace that are no duplicate and not trashed', async () => {
    const { query, repository } = repositoryWith([]);

    await pendingEvents(repository, 'ws-1', '2026-10-04', null, asIs);

    expect(query.conditions).toContain('t.workspaceId = :workspaceId');
    expect(query.conditions).toContain('t.isPending = true AND t.isDuplicate = false');
    expect(query.conditions.join(' ')).toContain('trashed.deleted_at IS NOT NULL');
  });

  it('leaves out pending rows of an uploaded camt file, which no pull replaces once booked (#1821)', async () => {
    const { query, repository } = repositoryWith([]);

    await pendingEvents(repository, 'ws-1', '2026-10-04', null, asIs);

    const call = query.andWhere.mock.calls.find((args: unknown[]) =>
      String(args[0]).includes('uploaded.file_type = :unsettledFileType'),
    );
    expect(call?.[0]).toContain('uploaded.id = t.statementId');
    expect(call?.[0]).toContain('uploaded.workspace_id = t.workspaceId');
    expect(call?.[1]).toEqual({ unsettledFileType: 'camt' });
  });

  it('leaves out holds older than the bank keeps one, which only a pull would remove', async () => {
    const { query, repository } = repositoryWith([]);

    await pendingEvents(repository, 'ws-1', '2026-10-04', null, asIs);

    expect(query.conditions).toContain('t.transactionDate >= :pendingSince');
    const params = query.andWhere.mock.calls.find(
      (call: unknown[]) => call[0] === 't.transactionDate >= :pendingSince',
    )[1];
    expect(params).toEqual({ pendingSince: '2026-09-20' });
  });
});

describe('ForecastService everyday spending beside subscriptions', () => {
  const HISTORY = 2000;
  const today = formatDateOnly(new Date());
  const charge = (vendor: string, amount: number, inDays: number) => ({
    date: addDays(today, inDays),
    label: vendor,
    amount,
    source: 'subscription',
    sourceId: `sub:${vendor}`,
    isOverdue: false,
  });
  const monthly = (vendor: string, amount: number, firstInDays: number) =>
    Array.from({ length: 12 }, (_, month) => charge(vendor, amount, firstInDays + month * 30));
  /** A row linked to a subscription as its charge, as the charges query answers it. */
  const linked = (vendor: string, party: string | null, amount: number) => ({
    subscriptionId: `sub:${vendor}`,
    currency: 'EUR',
    party,
    amount: String(amount),
  });

  const forecastWith = async (
    items: unknown[],
    history: { monthlyExpense: number; expenseByParty: Array<{ party: string; monthly: number }> },
    charges: unknown[] = [],
    schedules: unknown[] = [],
    reserve?: unknown,
  ) => {
    const queries: any[] = [];
    const rawQuery = vi.fn(async (sql: string) =>
      sql.includes('FROM subscriptions') ? schedules : [{ count: 1 }],
    );
    const service = new ForecastService(
      {
        createQueryBuilder: vi.fn(() => {
          const query = recordingQuery([]);
          query.getRawMany = vi.fn(async () =>
            query.innerJoin.mock.calls.some((call: unknown[]) => call[0] === 'subscription_charges')
              ? charges
              : [],
          );
          queries.push(query);
          return query;
        }),
        query: rawQuery,
      } as any,
      {} as any,
      {} as any,
      { findOne: vi.fn(async () => ({ currency: 'EUR' })) } as any,
      {
        getCommitments: vi.fn(async () => ({ items, openingBalance: 10_000, unscheduledCommitted: 0 })),
      } as any,
      {} as any,
      { getRateOrNull: vi.fn(async () => 1) } as any,
      reserve ? ({ getReserve: vi.fn(async () => reserve) } as any) : undefined,
    );
    vi.spyOn(service, 'receivableEvents').mockResolvedValue([]);
    vi.spyOn(service, 'invoiceEvents').mockResolvedValue([]);
    vi.spyOn(service as any, 'goalEvents').mockResolvedValue([]);
    vi.spyOn(service as any, 'monthlyHistory').mockResolvedValue({
      monthlyIncome: 0,
      monthsObserved: 3,
      incomeByParty: [],
      ...history,
    });
    const result = await service.getForecast('ws-1', { days: 90 });
    return { result, queries, rawQuery };
  };
  const plain = { monthlyExpense: HISTORY, expenseByParty: [{ party: 'ACME Grocer', monthly: HISTORY }] };

  it('leaves safe-to-spend unknown, naming the currency, when the tax reserve is unknown', async () => {
    const { result } = await forecastWith([], plain, [], [], {
      currency: 'EUR',
      total: null,
      missingRateCurrencies: ['XTS'],
    });

    expect(result.safeToSpend.amount).toBeNull();
    expect(result.taxReserve).toBeNull();
    expect(result.missingRates).toEqual(['XTS']);
  });

  it('lowers the forecast by a new subscription that history has not seen yet', async () => {
    const before = await forecastWith([], plain);
    const after = await forecastWith(monthly('ACME Stream', 500, 7), plain);

    expect(after.result.everydayMonthly).toBe(HISTORY);
    expect(after.result.closingBalance).toBeCloseTo(before.result.closingBalance - 3 * 500, 0);
  });

  it('takes a yearly subscription paid last month out of the average whole, not by a twelfth', async () => {
    const yearly = 1200;
    const history = {
      monthlyExpense: HISTORY + yearly / 3,
      expenseByParty: [...plain.expenseByParty, { party: 'ACME Cloud', monthly: yearly / 3 }],
    };

    const { result } = await forecastWith([charge('ACME Cloud', yearly, 330)], history, [
      linked('ACME Cloud', 'ACME Cloud', yearly),
    ]);

    expect(result.everydayMonthly).toBe(HISTORY);
  });

  it('leaves the average alone for a yearly subscription with no charge in the history', async () => {
    const { result } = await forecastWith([charge('ACME Cloud', 1200, 150)], plain);

    expect(result.everydayMonthly).toBe(HISTORY);
  });

  it('takes out a linked charge whose payee reads nothing like the vendor', async () => {
    const history = {
      monthlyExpense: HISTORY + 500,
      expenseByParty: [...plain.expenseByParty, { party: 'PAYPAL *STREAMCO', monthly: 500 }],
    };

    const { result } = await forecastWith(monthly('Stream Co', 500, 7), history, [
      linked('Stream Co', 'PAYPAL *STREAMCO', 1500),
    ]);

    expect(result.everydayMonthly).toBe(HISTORY);
  });

  /** A subscription row as the schedules query answers it, dates relative to today. */
  const schedule = (vendor: string, frequency: string, nextInDays: number, createdInDays: number) => ({
    id: `sub:${vendor}`,
    frequency,
    next: addDays(today, nextInDays),
    last: null,
    created: addDays(today, createdInDays),
  });
  const mismatched = (payee: string, monthly: number) => ({
    monthlyExpense: HISTORY + monthly,
    expenseByParty: [...plain.expenseByParty, { party: payee, monthly }],
  });

  it('takes out an unlinked subscription its schedule charged, whatever its payee reads', async () => {
    const { result } = await forecastWith(
      monthly('Stream Co', 500, 7),
      mismatched('PAYPAL *STREAMCO', 500),
      [],
      [schedule('Stream Co', 'monthly', 7, -400)],
    );

    expect(result.everydayMonthly).toBe(HISTORY);
  });

  it('reads the schedules of the unlinked subscriptions of the workspace only', async () => {
    const { rawQuery } = await forecastWith(
      [...monthly('Stream Co', 500, 7), ...monthly('ACME Cloud', 50, 3)],
      plain,
      [linked('ACME Cloud', 'ACME Cloud', 150)],
    );

    const [sql, params] = rawQuery.mock.calls.find(([text]) => text.includes('FROM subscriptions'))!;
    expect(sql).toContain('workspace_id = $1 AND id = ANY($2::uuid[])');
    expect(params).toEqual(['ws-1', ['sub:Stream Co']]);
  });

  it('takes nothing out for an unlinked subscription added after the history', async () => {
    const before = await forecastWith([], plain);
    const after = await forecastWith(monthly('Stream Co', 500, 7), plain, [], [
      schedule('Stream Co', 'monthly', 7, -1),
    ]);

    expect(after.result.everydayMonthly).toBe(HISTORY);
    expect(after.result.closingBalance).toBeCloseTo(before.result.closingBalance - 3 * 500, 0);
  });

  it('takes nothing out for an unlinked yearly subscription not due in the history', async () => {
    const { result } = await forecastWith([charge('Stream Co', 1200, 150)], plain, [], [
      schedule('Stream Co', 'annual', 150, -800),
    ]);

    expect(result.everydayMonthly).toBe(HISTORY);
  });

  it('takes a twelfth out for an unlinked yearly subscription paid in the history, as before', async () => {
    const { result } = await forecastWith(
      [charge('Stream Co', 1200, 330)],
      mismatched('PAYPAL *STREAMCO', 400),
      [],
      [schedule('Stream Co', 'annual', 330, -800)],
    );

    expect(result.everydayMonthly).toBeCloseTo(HISTORY + 400 - 100, 6);
  });

  it('reads the linked charges of the workspace like the history average', async () => {
    const { queries } = await forecastWith(monthly('ACME Stream', 500, 7), plain);

    const chargesQuery = queries.find(query =>
      query.innerJoin.mock.calls.some((call: unknown[]) => call[0] === 'subscription_charges'),
    );
    expect(chargesQuery.conditions).toEqual(
      expect.arrayContaining([
        't.workspaceId = :workspaceId',
        't.isVerified = true',
        spendingSideSql('t'),
        't.isDuplicate = false',
        't.transferPairId IS NULL',
        't.transactionDate >= :since',
        't.transactionDate <= :until',
      ]),
    );
    expect(chargesQuery.innerJoin.mock.calls[0][2]).toContain('c.workspace_id = t.workspaceId');
  });
});

describe('ForecastService goals without a rate', () => {
  const goal = (over: Record<string, unknown>) => ({
    id: 'goal-1',
    name: 'ACME Camera',
    currency: 'EUR',
    targetDate: '2027-06-01',
    isReached: false,
    remaining: null,
    account: { currency: 'EUR', unconvertedCurrencies: ['ZZM'] },
    ...over,
  });
  const events = async (goals: unknown[]) => {
    const service = new ForecastService(
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { findAll: async () => goals } as any,
      { getRateOrNull: async () => null } as any,
    );
    service.forecastRates.begin();
    const planned = await service.goalEvents('ws-1', 'EUR', '2026-12-10', '2027-03-10');
    return { planned, ...service.forecastRates.finish() };
  };

  it('names the currency of a goal it cannot plan, instead of planning nothing for it', async () => {
    await expect(events([goal({})])).resolves.toEqual({ planned: [], missingRates: ['ZZM'] });
  });

  it('names the account or goal currency when no row is what lacks the rate', async () => {
    const followed = goal({ currency: 'XTS', account: { currency: 'EUR' } });

    await expect(events([followed])).resolves.toMatchObject({ missingRates: ['XTS'] });
  });

  it('stays known for a goal whose date has passed', async () => {
    await expect(events([goal({ targetDate: '2026-01-01' })])).resolves.toEqual({ planned: [] });
  });
});

describe('ForecastService goals marked done', () => {
  const goal = (id: string, completedAt: string | null) => ({
    id,
    name: id,
    currency: 'EUR',
    targetDate: '2027-06-01',
    isReached: false,
    // Spent from the followed account after the purchase: short of the target again.
    remaining: 600,
    account: null,
    completedAt,
  });
  const plannedFor = async (goals: unknown[]) => {
    const service = new ForecastService(
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { findAll: async () => goals } as any,
      { getRateOrNull: async () => 1 } as any,
    );
    const planned = await service.goalEvents('ws-1', 'EUR', '2026-12-10', '2027-03-10');
    return new Set(planned.map(event => event.sourceId));
  };

  it('sets nothing aside for a goal marked done, however far short it is', async () => {
    const sources = await plannedFor([goal('Bought', '2026-12-01T10:00:00Z'), goal('Saving', null)]);

    expect([...sources]).toEqual(['Saving']);
  });
});

describe('ForecastService paydays twice a month', () => {
  afterEach(() => vi.useRealTimers());

  it('keeps a payer of the 1st and the 15th on those days instead of every 14 days (#2031)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-24T12:00:00Z'));
    const salary = 2000;
    const paydays = ['07', '08', '09', '10', '11', '12'].flatMap(month =>
      ['01', '15'].map(day => ({
        counterpartyName: 'ACME Payroll',
        amount: String(salary),
        currency: 'EUR',
        transactionDate: `2026-${month}-${day}`,
      })),
    );
    const service = new ForecastService(
      {
        createQueryBuilder: vi.fn(() => {
          const query = recordingQuery([]);
          query.getRawMany = vi.fn(async () =>
            query.select.mock.calls.some((call: unknown[]) =>
              String(call[0]).includes('"counterpartyName"'),
            )
              ? paydays
              : [],
          );
          return query;
        }),
        query: vi.fn(async () => [{ count: 1 }]),
      } as any,
      {} as any,
      {} as any,
      { findOne: vi.fn(async () => ({ currency: 'EUR' })) } as any,
      {
        getCommitments: vi.fn(async () => ({ items: [], openingBalance: 0, unscheduledCommitted: 0 })),
      } as any,
      {} as any,
      { getRateOrNull: vi.fn(async () => 1) } as any,
    );
    vi.spyOn(service, 'receivableEvents').mockResolvedValue([]);
    vi.spyOn(service, 'invoiceEvents').mockResolvedValue([]);
    vi.spyOn(service as any, 'goalEvents').mockResolvedValue([]);
    vi.spyOn(service as any, 'monthlyHistory').mockResolvedValue({
      monthlyIncome: 0,
      monthlyExpense: 0,
      monthsObserved: 3,
      incomeByParty: [],
      expenseByParty: [],
    });

    const result = await service.getForecast('ws-1', { days: 90 });

    const income = result.events.filter(event => event.kind === 'income').map(event => event.date);
    expect(income).toEqual([
      '2027-01-01',
      '2027-01-15',
      '2027-02-01',
      '2027-02-15',
      '2027-03-01',
      '2027-03-15',
    ]);
    expect(result.safeToSpend.nextIncomeDate).toBe('2027-01-01');
    // A year holds 24 paydays of a twice-a-month payer, not 26.
    expect(result.runwayChange).toBe(24 * salary);
  });
});
