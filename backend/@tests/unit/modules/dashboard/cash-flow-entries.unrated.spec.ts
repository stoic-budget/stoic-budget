import { loadDayConverter } from '@/modules/exchange-rates/day-converter';
import { CashFlowEntriesService } from '@/modules/dashboard/cash-flow-entries.service';

vi.mock('@/modules/dashboard/bill-hrefs', () => ({
  recentRowHrefs: async () => () => null,
  readableRowSql: () => 'true',
}));

const row = (id: string, currency: string, debit: string) => ({
  id,
  date: '2026-10-03',
  counterpartyName: id,
  fileName: null,
  transactionType: 'expense',
  isRefund: false,
  moved: debit,
  currency,
  isPrivate: false,
  ownerMemberId: null,
  statementId: null,
  statementStatus: null,
  parsingDetails: null,
});

const rates = { getRateOrNull: vi.fn(async (from: string) => (from === 'XTS' ? null : 1)) };

describe('cash-flow entries with a currency that has no rate', () => {
  it('keeps the unrated row, with no amount, and ranks nothing that day', async () => {
    const query: any = {};
    for (const method of ['leftJoin', 'select', 'addSelect', 'andWhere', 'where', 'setParameter']) {
      query[method] = vi.fn(() => query);
    }
    query.getRawMany = vi.fn(async () => [
      row('ACME Small', 'EUR', '5'),
      row('ACME Abroad', 'XTS', '40'),
      row('ACME Large', 'EUR', '90'),
    ]);
    const dashboard = {
      getWorkspaceCurrency: vi.fn(async () => 'EUR'),
      applyActiveStatementTransactionFilters: vi.fn(),
      dayConverter: (to: string, rows: any[], id: string) =>
        loadDayConverter(rates as never, to, rows, id),
    };
    const nothing = { find: vi.fn(async () => []), createQueryBuilder: vi.fn(() => query) };
    const empty: any = { find: vi.fn(async () => []) };
    const service = new CashFlowEntriesService(
      nothing as never,
      empty as never,
      empty as never,
      dashboard as never,
      { withinLimitSpending: vi.fn(async () => []) } as never,
    );

    const { entries } = await service.getCashFlowEntries('ws-1', '2026-10', null);

    expect(entries.map(entry => [entry.name, entry.amount])).toEqual([
      ['ACME Small', 5],
      ['ACME Abroad', null],
      ['ACME Large', 90],
    ]);
  });
});
