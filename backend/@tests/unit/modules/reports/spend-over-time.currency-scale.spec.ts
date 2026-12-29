import { buildReportsService } from './helpers/build-reports-service';

// A three-decimal workspace currency keeps its fils in every figure (#2118).

function spendService(
  currency: string,
  rows: Array<{ period: string; income: string; expense: string; count: string; currency: string; day: string }>,
) {
  const qb: any = {};
  for (const method of ['where', 'andWhere', 'leftJoin', 'select', 'addSelect', 'groupBy', 'addGroupBy', 'orderBy']) {
    qb[method] = vi.fn().mockReturnValue(qb);
  }
  qb.getRawMany = vi.fn().mockResolvedValue(rows);
  return buildReportsService({
    transactionRepository: { createQueryBuilder: vi.fn().mockReturnValue(qb) },
    workspaceRepository: { findOne: vi.fn(async () => ({ currency })) },
  });
}

const january = { groupBy: 'month', dateFrom: '2025-01-01', dateTo: '2025-01-31' } as any;

describe('Spend over time in the workspace currency scale (#2118)', () => {
  it('keeps the fils of each period and of the totals in a KWD workspace', async () => {
    const rows = [
      { period: '2025-01', income: '0', expense: '12.346', count: '1', currency: 'KWD', day: '2025-01-10' },
      { period: '2025-01', income: '0', expense: '3.457', count: '1', currency: 'KWD', day: '2025-01-11' },
      { period: '2025-01', income: '100.001', expense: '0', count: '1', currency: 'KWD', day: '2025-01-12' },
    ];

    const result = await spendService('KWD', rows).getSpendOverTimeReport('ws-kwd', january);

    expect(result.points[0]).toMatchObject({ income: 100.001, expense: 15.803, net: 84.198, count: 3 });
    expect(result.totals).toEqual({
      income: 100.001,
      expense: 15.803,
      net: 84.198,
      count: 3,
      avgPerPeriod: 84.198,
    });
  });

  it('still rounds to cents in a two-decimal workspace', async () => {
    const rows = [
      { period: '2025-01', income: '0', expense: '12.346', count: '1', currency: 'EUR', day: '2025-01-10' },
    ];

    const result = await spendService('EUR', rows).getSpendOverTimeReport('ws-eur', january);

    expect(result.points[0]).toMatchObject({ expense: 12.35, net: -12.35 });
    expect(result.totals.expense).toBe(12.35);
  });

  it('still rounds a zero-decimal workspace to hundredths, as before', async () => {
    const rows = [
      { period: '2025-01', income: '0', expense: '1234.567', count: '1', currency: 'JPY', day: '2025-01-10' },
    ];

    const result = await spendService('JPY', rows).getSpendOverTimeReport('ws-jpy', january);

    expect(result.totals.expense).toBe(1234.57);
  });
});
