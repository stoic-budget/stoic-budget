import { CustomTableRateRecalcScheduler } from '@/modules/custom-tables/custom-table-rate-recalc.scheduler';

const TABLES = [
  { id: 'mine', workspaceId: 'ws-1' },
  { id: 'theirs', workspaceId: 'ws-2' },
];

describe('rate recalc for one workspace', () => {
  it("never recalculates another workspace's table", async () => {
    // Answers as the database would: filtered only when the statement asks for it.
    const query = vi.fn(async (sql: string, params: unknown[]) =>
      sql.includes('t.workspace_id = $2')
        ? TABLES.filter(table => table.workspaceId === params[1])
        : TABLES,
    );
    const conversionStale = vi.fn(async () => ({ stale: false }));
    const scheduler = new (CustomTableRateRecalcScheduler as unknown as new (
      ...args: unknown[]
    ) => CustomTableRateRecalcScheduler)({ query });
    Object.assign(scheduler, { tables: { query }, mixedMoney: { conversionStale }, lease: undefined });

    await scheduler.recalcStaleTables('ws-1');

    expect(conversionStale.mock.calls).toEqual([['mine']]);
  });
});
