import {
  CustomTableColumnType,
  type CustomTableColumn,
} from '../../../../src/entities/custom-table-column.entity';
import { buildReportsService } from './helpers/build-reports-service';

// Two tables of a EUR workspace, one in euro and one in tenge: their amounts are never one figure.

const column = (tableId: string, key: string, title: string, type: CustomTableColumnType) => ({
  tableId,
  key,
  title,
  type,
  position: 0,
});

const columns = ['t-eur', 't-kzt'].flatMap(tableId => [
  column(tableId, 'amount', 'Amount', CustomTableColumnType.NUMBER),
  column(tableId, 'who', 'Counterparty', CustomTableColumnType.TEXT),
  column(tableId, 'cur', 'Currency', CustomTableColumnType.TEXT),
]) as CustomTableColumn[];

const now = new Date();
const row = (id: string, tableId: string, amount: number, cur: string) => ({
  id,
  tableId,
  rowNumber: 1,
  data: { amount, who: `Shop ${id}`, cur },
  createdAt: now,
  updatedAt: now,
});

function service(rows: ReturnType<typeof row>[]) {
  let query = 0;
  return buildReportsService({
    customTableRepository: {
      find: async () => [
        { id: 't-eur', name: 'Euro', source: 'manual', category: null },
        { id: 't-kzt', name: 'Tenge', source: 'manual', category: null },
      ],
      manager: { findOne: async () => ({ currency: 'EUR', timeZone: 'UTC' }) },
    },
    customTableColumnRepository: { find: async () => columns },
    customTableRowRepository: {
      find: async () => rows,
      createQueryBuilder: () => {
        const qb = {
          where: () => qb,
          andWhere: () => qb,
          // The current period first, then the one before it.
          getMany: async () => (query++ === 0 ? rows : []),
        };
        return qb;
      },
    },
  });
}

const mixed = () => [row('1', 't-eur', -10, 'EUR'), row('2', 't-kzt', -5000, 'KZT')];

describe('custom tables in two currencies', () => {
  it('has no summed figure in the summary, and names both currencies', async () => {
    const result = await service(mixed()).getCustomTablesSummary('ws-1', {} as never);

    expect(result.currencies).toEqual(['EUR', 'KZT']);
    expect(result.totals).toEqual({ income: null, expense: null, net: null, rows: 2 });
    expect([result.timeseries, result.categories, result.counterparties]).toEqual([[], [], []]);
    expect(result.recent.map(item => [item.amount, item.currency])).toEqual([
      [-10, 'EUR'],
      [-5000, 'KZT'],
    ]);
    // A table in one currency keeps its own figures.
    expect(result.tables.map(table => table.expense)).toEqual([10, 5000]);
  });

  it('has no summed figure in the report, and keeps one line per currency', async () => {
    const result = await service(mixed()).getCustomTablesReport('ws-1', {} as never);

    expect(result.currencies).toEqual(['EUR', 'KZT']);
    expect(result.totals).toEqual({ total: null, manualTotal: null, operations: 2 });
    expect(result.comparison).toMatchObject({ totalDelta: null, totalPercentage: null });
    expect(result.timeseries).toEqual([]);
    expect(result.sourceSplit).toEqual({ manual: null });
    expect(result.aggregatedRows.map(item => [item.currency, item.total])).toEqual([
      ['EUR', 10],
      ['KZT', 5000],
    ]);
  });

  it('adds up rows that share a currency, a blank one being the workspace’s', async () => {
    const same = [row('1', 't-eur', -10, 'EUR'), row('2', 't-kzt', -5, '')];

    const summary = await service(same).getCustomTablesSummary('ws-1', {} as never);
    const report = await service(same).getCustomTablesReport('ws-1', {} as never);

    expect(summary.totals).toEqual({ income: 0, expense: 15, net: -15, rows: 2 });
    expect(report.totals.total).toBe(15);
  });
});
