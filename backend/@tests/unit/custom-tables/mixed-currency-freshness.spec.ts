import { CustomTableColumnType } from '../../../src/entities/custom-table-column.entity';
import { CustomTableMixedMoneyService } from '../../../src/modules/custom-tables/custom-table-mixed-money.service';
import { FormulaRecalcService } from '../../../src/modules/custom-tables/formula-recalc.service';

/**
 * Table-wide formula cells over money in several currencies are stored
 * converted at the day's rate; they must not outlive the day or a change of
 * the workspace currency, and their label follows the stored currency (#648).
 */
const TODAY = new Date().toISOString().slice(0, 10);
const columns = [
  { key: 'amount', type: CustomTableColumnType.CURRENCY, config: { source: { field: 'amount' } } },
  { key: 'code', type: CustomTableColumnType.TEXT, config: { source: { field: 'currency' } } },
  { key: 'running', type: CustomTableColumnType.FORMULA, config: { expression: 'RUNNING_SUM([amount])' } },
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

describe('converted formula cells stay current (#648)', () => {
  it('are stale from the next day, after a workspace currency change, or without a stamp', async () => {
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const stale = async (stamp: unknown, workspace?: string) =>
      (await mixedMoney(stamp, workspace).service.conversionStale('t'))?.stale;

    expect(await stale({ mixed: true, currency: 'EUR', date: TODAY })).toBe(false);
    expect(await stale({ mixed: true, currency: 'EUR', date: yesterday })).toBe(true);
    expect(await stale({ mixed: true, currency: 'EUR', date: TODAY }, 'USD')).toBe(true);
    expect(await stale(null)).toBe(true);
    // A table in one currency keeps its stored values: no rate is in them.
    expect(await stale({ mixed: false, date: yesterday })).toBe(false);
  });

  it('leaves a table without a formula over its money alone, without reading it', async () => {
    const { service, tables } = mixedMoney(null, 'EUR', columns.slice(0, 2));

    expect(await service.conversionStale('t')).toBeNull();
    expect(tables.findOne).not.toHaveBeenCalled();
  });

  it('recalculates a stale table before it is read, and stamps what its cells are in', async () => {
    const rows = [
      { id: 'r1', rowNumber: 1, data: { amount: 100, code: 'USD' }, computed: {} },
      { id: 'r2', rowNumber: 2, data: { amount: 10, code: 'EUR' }, computed: {} },
    ];
    const rowRepository = {
      count: vi.fn(async () => rows.length),
      find: vi.fn(async () => rows),
      query: vi.fn(async () => undefined),
    };
    const { service: money } = mixedMoney({ mixed: true, currency: 'USD', date: TODAY });
    const recalc = new FormulaRecalcService(
      rowRepository as never,
      { find: vi.fn(async () => columns) } as never,
      undefined,
      money,
    );

    await recalc.ensureConvertedFresh('t');

    const stampWrite = rowRepository.query.mock.calls.find(([sql]) => /convertedAt/.test(String(sql)));
    expect(stampWrite?.[1]).toEqual([JSON.stringify({ mixed: true, currency: 'EUR', date: TODAY }), 't']);
    // RUNNING_SUM at today's rate: 100 USD * 0.5, then + 10 EUR.
    const computed = rowRepository.query.mock.calls.find(([sql]) => /SET computed/.test(String(sql)));
    expect(computed?.[1]).toEqual(['r1', JSON.stringify({ running: 50 }), 'r2', JSON.stringify({ running: 60 })]);
  });

  it('does not recalculate a fresh table', async () => {
    const rowRepository = { count: vi.fn(), find: vi.fn(), query: vi.fn() };
    const { service: money } = mixedMoney({ mixed: true, currency: 'EUR', date: TODAY });
    const recalc = new FormulaRecalcService(
      rowRepository as never,
      { find: vi.fn(async () => columns) } as never,
      undefined,
      money,
    );

    await recalc.ensureConvertedFresh('t');

    expect(rowRepository.find).not.toHaveBeenCalled();
  });
});
