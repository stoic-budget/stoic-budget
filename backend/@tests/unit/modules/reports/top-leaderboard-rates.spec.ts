import { TemplateReportRowsLoader } from '@/modules/reports/template-report-rows.loader';
import { TopLeaderboardReport } from '@/modules/reports/top-leaderboard.report';
import { TransactionType } from '@/entities/transaction.entity';

const spent = (currency: string, day: string) => ({
  id: `${currency}-${day}`,
  amount: '10',
  debit: '10',
  currency,
  transactionType: TransactionType.EXPENSE,
  counterpartyName: 'ACME Store',
  transactionDate: new Date(`${day}T00:00:00Z`),
  statementId: null,
});

describe('top leaderboard rates', () => {
  it('names the currency that leaves the change unknown, and keeps this period whole', async () => {
    // The current period first, then the one before it.
    const periods = [[spent('EUR', '2026-03-02')], [spent('ZZQ', '2026-02-02')]];
    let call = 0;
    const qb = {
      leftJoinAndSelect: () => qb,
      where: () => qb,
      andWhere: () => qb,
      getMany: async () => periods[call++],
    };
    const transactions = {
      createQueryBuilder: () => qb,
      manager: {
        find: async () => [],
        query: async () => [],
        createQueryBuilder: () => {
          const empty: any = new Proxy(
            {},
            {
              get: (_target, name) =>
                name === 'then'
                  ? undefined
                  : name === 'getRawMany' || name === 'getMany'
                    ? async () => []
                    : () => empty,
            },
          );
          return empty;
        },
      },
    };
    const loader = new TemplateReportRowsLoader(
      transactions as never,
      { findOne: async () => ({ currency: 'EUR' }) } as never,
      { getRateOrNull: async () => null } as never,
    );
    const report = new TopLeaderboardReport(transactions as never, loader, {} as never);

    const result = await report.getTopLeaderboard(
      'ws-1',
      { type: 'expense', groupBy: 'payee', dateFrom: '2026-03-01', dateTo: '2026-03-31' },
      null,
    );

    expect(result.missing).toEqual([]);
    expect(result.totals?.total).toBe(10);
    expect(result.comparison).toBeNull();
    expect(result.previousMissing).toEqual([{ currency: 'ZZQ', firstDay: '2026-02-02' }]);
  });
});
