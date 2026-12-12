import { resetWorkspaceZoneCache } from '@/common/utils/workspace-time-zone.util';
import type { CustomTableColumn } from '@/entities/custom-table-column.entity';
import type { CustomTableRow } from '@/entities/custom-table-row.entity';
import { FormulaRecalcService } from '@/modules/custom-tables/formula-recalc.service';
import { evaluateFormula } from '@/modules/custom-tables/helpers/formula-evaluator';
import { applyFormulaColumns } from '@/modules/custom-tables/helpers/row-data';

const columns = [
  { key: 'today', type: 'formula', config: { expression: 'TODAY()' } },
  { key: 'month', type: 'formula', config: { expression: 'MONTH(TODAY())' } },
] as unknown as CustomTableColumn[];

describe("TODAY() is the workspace's day", () => {
  beforeEach(() => {
    resetWorkspaceZoneCache();
    vi.useFakeTimers({ toFake: ['Date'] });
    // 22:00 UTC on 31 March is already 1 April at UTC+14.
    vi.setSystemTime(new Date('2026-03-31T22:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('on a row the recalculation has not reached', () => {
    const row = { data: {}, computed: {} } as unknown as CustomTableRow;

    applyFormulaColumns([row], columns, '2026-04-01');

    expect(row.data).toEqual({ today: '2026-04-01', month: 4 });
  });

  it('in the recalculation, previews and summaries of a table', async () => {
    const workspaces = {
      findOne: async () => ({ settings: { timeZone: 'Pacific/Kiritimati' } }),
    };
    const tables = { findOne: async () => ({ workspaceId: 'ws-1' }) };
    const rowRepository = {
      find: async () => [{ id: 'r-1', rowNumber: 1, data: {}, computed: {} }],
      manager: {
        getRepository: (entity: { name: string }) =>
          entity.name === 'Workspace' ? workspaces : tables,
      },
    };
    const service = new FormulaRecalcService(rowRepository as never, {} as never);

    const { evaluator } = await service.buildEvaluator('t-1', columns);

    expect(evaluator.rows[0]).toMatchObject({ today: '2026-04-01', month: 4 });
    expect(evaluateFormula('TODAY()', {}, evaluator.summaryContext())).toBe('2026-04-01');
  });
});
