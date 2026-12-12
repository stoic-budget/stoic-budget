import { StatementsSummaryReport } from '@/modules/reports/statements-summary.report';

const row = (id: string, type: string, currency: string, amount: number, counterpartyName: string) => ({
  id,
  transactionType: type,
  currency,
  amount,
  counterpartyName,
  // A `date` column hydrates as its text, whatever the zone.
  transactionDate: '2026-03-02',
  updatedAt: new Date(2026, 2, 2),
});

describe('statements summary with a row without a rate', () => {
  it('keeps the series and rankings, null only where that row counts', async () => {
    const rows = [
      row('1', 'income', 'EUR', 50, 'ACME'),
      row('2', 'expense', 'ZZM', 9000, 'Beta'),
    ];
    const query: object = new Proxy(
      {},
      {
        get: (_, name) =>
          name === 'getMany' ? async () => rows : name === 'then' ? undefined : () => query,
      },
    );
    const loader = {
      toWorkspaceCurrency: async () => {
        rows[1].amount = 0;
        return { currency: 'EUR', missingRates: ['ZZM'], missing: [] };
      },
    };
    const report = new StatementsSummaryReport(
      { createQueryBuilder: () => query, manager: { findOne: async () => null } } as never,
      loader as never,
    );

    const summary = await report.getStatementsSummary('ws-1');

    expect(summary.timeseries).toEqual([{ date: '2026-03-02', income: 50, expense: null }]);
    expect(summary.categories).toMatchObject([{ amount: null, rows: 1 }]);
    expect(summary.counterparties).toEqual([{ name: 'ACME', amount: 50, rows: 1 }]);
  });
});
