import { TransactionType } from '@/entities/transaction.entity';
import { TemplateReportRowsLoader } from '@/modules/reports/template-report-rows.loader';
import { TopLeaderboardReport } from '@/modules/reports/top-leaderboard.report';

const store = 'ACME Store';

/** €100 at the store from a bank statement, €60 of it paid back by hand and linked to it. */
const expense = {
  id: 'tx-expense',
  amount: '100',
  debit: '100',
  currency: 'EUR',
  transactionType: TransactionType.EXPENSE,
  counterpartyName: store,
  isPrivate: false,
  ownerMemberId: null,
  transactionDate: new Date('2026-03-10T00:00:00Z'),
  statementId: 'st-bank',
  statement: { fileType: 'ofx', bankName: 'Example Bank', parsingDetails: null },
  category: { id: 'cat-1', name: 'Shopping', type: 'expense' },
};
const repayment = {
  id: 'tx-repayment',
  amount: '60',
  credit: '60',
  currency: 'EUR',
  transactionType: TransactionType.INCOME,
  counterpartyName: 'Member One',
  isPrivate: false,
  ownerMemberId: null,
  reimbursementOfId: expense.id,
  reimbursementOf: expense,
  transactionDate: new Date('2026-03-12T00:00:00Z'),
  statementId: 'st-typed',
  statement: { fileType: 'csv', parsingDetails: { detectedBy: 'manual-expense' } },
  category: { id: 'cat-1', name: 'Shopping', type: 'expense' },
};

function reportOf(rows: unknown[]) {
  // The current period first, then the one before it (empty).
  const periods = [rows, []];
  let call = 0;
  const qb: Record<string, unknown> = {
    getMany: async () => structuredClone(periods[call++] ?? []),
  };
  for (const method of ['leftJoinAndSelect', 'leftJoin', 'addSelect', 'where', 'andWhere']) {
    qb[method] = () => qb;
  }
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
  const transactions = {
    createQueryBuilder: () => qb,
    manager: { find: async () => [], query: async () => [], createQueryBuilder: () => empty },
  };
  const loader = new TemplateReportRowsLoader(
    transactions as never,
    { findOne: async () => ({ currency: 'EUR' }) } as never,
    { getRateOrNull: async () => 1 } as never,
  );
  return new TopLeaderboardReport(transactions as never, loader, {} as never);
}

const query = {
  type: 'expense' as const,
  groupBy: 'payee' as const,
  dateFrom: '2026-03-01',
  dateTo: '2026-03-31',
};

describe('top payees with a repayment linked to an expense (#1813)', () => {
  it('nets the repayment into the expense’s row, even when the two came in by different ways', async () => {
    const result = await reportOf([expense, repayment]).getTopLeaderboard('ws-1', query, null);
    expect(result.rows.map(row => [row.label, row.sourceChannel, row.total, row.count])).toEqual([
      [store, 'bank', 40, 2],
    ]);
    expect(result.totals?.total).toBe(40);
  });

  it('lists the repayment among the store’s operations, as it was booked', async () => {
    const result = await reportOf([expense, repayment]).getTopLeaderboard(
      'ws-1',
      { ...query, rowId: `bank:${store.toLowerCase()}` },
      null,
    );
    expect(result.records.map(record => [record.id, record.sourceChannel, record.amount])).toEqual(
      [
        ['tx-repayment', 'manual', -60],
        ['tx-expense', 'bank', 100],
      ],
    );
  });
});
