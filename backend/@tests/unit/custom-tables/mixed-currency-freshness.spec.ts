import { CustomTableColumnType } from '../../../src/entities/custom-table-column.entity';
import { CustomTableMixedMoneyService } from '../../../src/modules/custom-tables/custom-table-mixed-money.service';
import { CustomTableRateRecalcScheduler } from '../../../src/modules/custom-tables/custom-table-rate-recalc.scheduler';
import { FormulaRecalcService } from '../../../src/modules/custom-tables/formula-recalc.service';

/**
 * Table-wide formula cells over money in several currencies are stored at
 * the day's rate (#648). Reads never write: a daily job and a change of the
 * workspace currency bring them up to date, and the label names the day.
 */
// The workspace has no zone here, so its day is the UTC one, not the machine's.
const TODAY = new Date().toISOString().slice(0, 10);
const YESTERDAY = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
const columns = [
  { key: 'amount', type: CustomTableColumnType.CURRENCY, config: { source: { field: 'amount' } } },
  { key: 'code', type: CustomTableColumnType.TEXT, config: { source: { field: 'currency' } } },
  { key: 'running', type: CustomTableColumnType.FORMULA, config: { expression: 'RUNNING_SUM([amount])' } },
];
const rows = [
  { id: 'r1', rowNumber: 1, data: { amount: 100, code: 'USD' }, computed: {} },
  { id: 'r2', rowNumber: 2, data: { amount: 10, code: 'EUR' }, computed: {} },
];

function mixedMoney(stamp: unknown, workspace = 'EUR', cols: unknown[] = columns) {
  const tables = {
    findOne: vi.fn(async () => ({ id: 't', workspaceId: 'ws', viewSettings: stamp ? { convertedAt: stamp } : {} })),
  };
  const service = new CustomTableMixedMoneyService(
    tables as never,
    { find: vi.fn(async () => cols) } as never,
    { getRateOrNull: vi.fn(async () => 0.5) } as never,
    { resolve: vi.fn(async () => workspace) } as never,
  );
  return { service, tables };
}

/** A lease that records the keys it is asked for; `held`: another instance has it. */
function fakeLease(held = false) {
  const leases: string[] = [];
  const lease = {
    run: vi.fn(async (key: string, { wait }: { wait: boolean }, work: () => Promise<unknown>) => {
      leases.push(`${wait ? 'wait' : 'try'}:${key}`);
      return held && !wait ? null : work();
    }),
  };
  return { lease, leases };
}

function recalcWith(stamp: unknown, workspace?: string) {
  const { lease, leases } = fakeLease();
  const rowRepository = {
    count: vi.fn(async () => rows.length),
    find: vi.fn(async () => rows),
    query: vi.fn(async () => undefined),
  };
  const { service: money } = mixedMoney(stamp, workspace);
  const recalc = new FormulaRecalcService(
    rowRepository as never,
    { find: vi.fn(async () => columns) } as never,
    undefined,
    money,
    lease as never,
  );
  return { recalc, rowRepository, money, leases };
}

describe('converted formula cells over several currencies (#648)', () => {
  it('are stale from the next day, after a workspace currency change, or without a stamp', async () => {
    const stale = async (stamp: unknown, workspace?: string) =>
      (await mixedMoney(stamp, workspace).service.conversionStale('t'))?.stale;

    expect(await stale({ mixed: true, currency: 'EUR', date: TODAY })).toBe(false);
    expect(await stale({ mixed: true, currency: 'EUR', date: YESTERDAY })).toBe(true);
    expect(await stale({ mixed: true, currency: 'EUR', date: TODAY }, 'USD')).toBe(true);
    expect(await stale(null)).toBe(true);
    expect(await stale({ mixed: false, date: YESTERDAY })).toBe(false);
  });

  it('a rate-only recalc stamps the day and leaves the rows\' updated_at alone', async () => {
    const { recalc, rowRepository } = recalcWith(null);

    await recalc.recalcTable('t', { rateOnly: true });

    const computed = rowRepository.query.mock.calls.find(([sql]) => /SET computed/.test(String(sql)));
    expect(String(computed?.[0])).not.toMatch(/updated_at/);
    expect(computed?.[1]).toEqual(['r1', JSON.stringify({ running: 50 }), 'r2', JSON.stringify({ running: 60 })]);
    const stampWrite = rowRepository.query.mock.calls.find(([sql]) => /convertedAt/.test(String(sql)));
    expect(stampWrite?.[1]).toEqual([JSON.stringify({ mixed: true, currency: 'EUR', date: TODAY }), 't']);
  });

  it('holds a lease per table while it recalculates, for other instances', async () => {
    const { recalc, leases } = recalcWith(null);

    await recalc.recalcTable('t');

    expect(leases).toEqual(['wait:recalc:t']);
  });

  it('an edit\'s recalc still marks the rows updated, as before', async () => {
    const { recalc, rowRepository } = recalcWith(null);

    await recalc.recalcTable('t');

    const computed = rowRepository.query.mock.calls.find(([sql]) => /SET computed/.test(String(sql)));
    expect(String(computed?.[0])).toMatch(/updated_at = NOW\(\)/);
  });

  it('runs one recalc per table at a time: a call meanwhile runs once after it, later ones join that', async () => {
    const { recalc, rowRepository } = recalcWith(null);

    await Promise.all([
      recalc.recalcTable('t', { rateOnly: true }),
      recalc.recalcTable('t', { rateOnly: true }),
      recalc.recalcTable('t'),
      recalc.recalcTable('t', { rateOnly: true }),
    ]);

    expect(rowRepository.find).toHaveBeenCalledTimes(2);
    // The queued run carries an edit, so it marks the rows updated.
    const writes = rowRepository.query.mock.calls.filter(([sql]) => /SET computed/.test(String(sql)));
    expect(writes.map(([sql]) => /updated_at/.test(String(sql)))).toEqual([false, true]);
  });
});

describe('CustomTableRateRecalcScheduler (#648)', () => {
  function scheduler(
    tables: Array<{ id: string; workspaceId: string; stale: boolean | null }>,
    locked = true,
  ) {
    const query = vi.fn(async () => tables.map(({ id, workspaceId }) => ({ id, workspaceId })));
    const conversionStale = vi.fn(async (id: string) => {
      const table = tables.find(t => t.id === id);
      return table && table.stale !== null ? { stale: table.stale, workspaceId: table.workspaceId } : null;
    });
    const recalcTable = vi.fn(async (id: string) => {
      if (id === 'broken') throw new Error('boom');
      return { rows: 1, updated: 1 };
    });
    const bumpRows = vi.fn(async () => undefined);
    const { lease, leases: locks } = fakeLease(!locked);
    const job = new CustomTableRateRecalcScheduler(
      { query } as never,
      { recalcTable } as never,
      { conversionStale } as never,
      { bumpRows, bumpTable: vi.fn(async () => undefined) } as never,
      lease as never,
    );
    return { job, query, recalcTable, bumpRows, locks };
  }

  it('each day recalculates only the stale tables in several currencies, rate only, one failure not stopping the rest', async () => {
    const { job, query, recalcTable, bumpRows } = scheduler([
      { id: 'broken', workspaceId: 'ws', stale: true },
      { id: 'stale', workspaceId: 'ws', stale: true },
      { id: 'fresh', workspaceId: 'ws', stale: false },
    ]);

    await job.recalcStaleTables();

    // Mixed or not yet stamped, in standard workspaces only: never a past version.
    const [sql, params] = query.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toMatch(/'convertedAt' ->> 'mixed' = 'true'/);
    expect(sql).toMatch(/'convertedAt' IS NULL/);
    expect(params).toEqual(['standard']);
    expect(recalcTable.mock.calls).toEqual([
      ['broken', { rateOnly: true }],
      ['stale', { rateOnly: true }],
    ]);
    expect(bumpRows).toHaveBeenCalledWith('ws', 'stale');
  });

  it('runs on one instance at a time: another holding the job lease makes it skip', async () => {
    const free = scheduler([{ id: 'stale', workspaceId: 'ws', stale: true }]);
    await free.job.recalcStaleTables();
    expect(free.locks).toEqual(['try:rate-recalc']);

    const taken = scheduler([{ id: 'stale', workspaceId: 'ws', stale: true }], false);
    await taken.job.recalcStaleTables();
    expect(taken.query).not.toHaveBeenCalled();
    expect(taken.recalcTable).not.toHaveBeenCalled();
  });

  it('stamps a table with formulas but nothing to convert, so it is not checked again', async () => {
    const { job, query, recalcTable } = scheduler([{ id: 'plain', workspaceId: 'ws', stale: null }]);

    await job.recalcStaleTables();

    expect(recalcTable).not.toHaveBeenCalled();
    const stamp = (query.mock.calls as unknown as Array<[string, unknown[]]>).find(([sql]) => /jsonb_set/.test(sql));
    expect(stamp?.[1]).toEqual([JSON.stringify({ mixed: false }), 'plain']);
  });

  it('recalculates a workspace\'s tables when its currency changes, and only then', async () => {
    const { job, query, recalcTable, locks } = scheduler([{ id: 'stale', workspaceId: 'ws', stale: true }]);

    await job.onWorkspaceUpdated({ workspaceId: 'ws', changedFields: ['name'] } as never);
    expect(recalcTable).not.toHaveBeenCalled();

    await job.onWorkspaceUpdated({ workspaceId: 'ws', changedFields: ['currency'] } as never);
    expect((query.mock.calls[0] as unknown as [string, unknown[]])[1]).toEqual(['standard', 'ws']);
    // Its own lease: a daily run elsewhere does not swallow the change.
    expect(locks).toEqual(['try:rate-recalc:ws']);
    expect(recalcTable).toHaveBeenCalledWith('stale', { rateOnly: true });
  });

  it('recalculates the tables stamped today when a rate is entered: their cells may be waiting for it', async () => {
    const { job, recalcTable, bumpRows } = scheduler([{ id: 'today', workspaceId: 'ws', stale: false }]);

    await job.onManualRateSet({ workspaceId: 'ws' });

    expect(recalcTable).toHaveBeenCalledWith('today', { rateOnly: true });
    expect(bumpRows).toHaveBeenCalledWith('ws', 'today');
  });
});

describe('a cell waiting for a rate', () => {
  it('is stored empty and stamped today, and filled once the rate is entered', async () => {
    let rate: number | null = null;
    let stamp: unknown;
    let cells: unknown;
    const tables = {
      findOne: vi.fn(async () => ({
        id: 't',
        workspaceId: 'ws',
        viewSettings: stamp ? { convertedAt: stamp } : {},
      })),
    };
    const money = new CustomTableMixedMoneyService(
      tables as never,
      { find: vi.fn(async () => columns) } as never,
      { getRateOrNull: vi.fn(async () => rate) } as never,
      { resolve: vi.fn(async () => 'EUR') } as never,
    );
    const rowRepository = {
      count: vi.fn(async () => rows.length),
      find: vi.fn(async () => rows),
      query: vi.fn(async (sql: string, params: string[]) => {
        if (/FROM custom_tables t/.test(sql)) return [{ id: 't', workspaceId: 'ws' }];
        if (/SET computed/.test(sql)) cells = [JSON.parse(params[1] ?? ''), JSON.parse(params[3] ?? '')];
        if (/convertedAt/.test(sql)) stamp = JSON.parse(params[0] ?? '');
        return undefined;
      }),
    };
    const recalc = new FormulaRecalcService(
      rowRepository as never,
      { find: vi.fn(async () => columns) } as never,
      undefined,
      money,
    );
    const job = new CustomTableRateRecalcScheduler(
      rowRepository as never,
      recalc,
      money,
      { bumpRows: vi.fn(async () => undefined), bumpTable: vi.fn(async () => undefined) } as never,
    );

    await job.recalcStaleTables();

    expect(cells).toEqual([{ running: null }, { running: null }]);
    expect((await money.conversionStale('t'))?.stale).toBe(false);

    rate = 0.5;
    await job.onManualRateSet({ workspaceId: 'ws' } as never);

    expect(cells).toEqual([{ running: 50 }, { running: 60 }]);
  });
});

describe('tables from before the stamp existed (#648)', () => {
  /** A real recalc and scheduler over one unstamped table, as after the upgrade. */
  function upgraded(tableRows: typeof rows) {
    const rowRepository = {
      count: vi.fn(async () => tableRows.length),
      find: vi.fn(async () => tableRows),
      query: vi.fn(async (sql: string) =>
        /FROM custom_tables t/.test(sql) ? [{ id: 't', workspaceId: 'ws' }] : undefined,
      ),
    };
    const { service: money } = mixedMoney(null);
    const recalc = new FormulaRecalcService(
      rowRepository as never,
      { find: vi.fn(async () => columns) } as never,
      undefined,
      money,
    );
    const job = new CustomTableRateRecalcScheduler(
      rowRepository as never,
      recalc,
      money,
      { bumpRows: vi.fn(async () => undefined), bumpTable: vi.fn(async () => undefined) } as never,
    );
    const writes = (pattern: RegExp) =>
      rowRepository.query.mock.calls.filter(([sql]) => pattern.test(String(sql)));
    return { job, writes };
  }

  it('converts an unstamped table whose rows mix currencies, and stamps it', async () => {
    const { job, writes } = upgraded(rows);

    await job.recalcStaleTables();

    const [computed] = writes(/SET computed/);
    expect(computed?.[1]).toEqual(['r1', JSON.stringify({ running: 50 }), 'r2', JSON.stringify({ running: 60 })]);
    expect(String(computed?.[0])).not.toMatch(/updated_at/);
    expect(writes(/jsonb_set/)[0]?.[1]).toEqual([JSON.stringify({ mixed: true, currency: 'EUR', date: TODAY }), 't']);
  });

  it('stamps an unstamped table in one currency as such and leaves its values as they were', async () => {
    const single = [
      { id: 'r1', rowNumber: 1, data: { amount: 100, code: 'USD' }, computed: { running: 100 } },
      { id: 'r2', rowNumber: 2, data: { amount: 10, code: 'USD' }, computed: { running: 110 } },
    ];
    const { job, writes } = upgraded(single);

    await job.recalcStaleTables();

    expect(writes(/SET computed/)).toEqual([]);
    expect(writes(/jsonb_set/)[0]?.[1]).toEqual([JSON.stringify({ mixed: false }), 't']);
  });
});
