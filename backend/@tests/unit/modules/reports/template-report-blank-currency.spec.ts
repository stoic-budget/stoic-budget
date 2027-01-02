import { TemplateReportRowsLoader } from '@/modules/reports/template-report-rows.loader';

/** A template report, and so its scheduled e-mail, counts a row with no currency as every figure does. */

const spend = (id: string, currency: string) => ({
  id,
  transactionType: 'expense',
  debit: '100',
  amount: '100',
  currency,
  transactionDate: '2026-12-10',
  categoryId: 'cat-1',
  category: { id: 'cat-1', name: 'Groceries', type: 'expense' },
  counterpartyName: 'ACME Store',
  tags: [],
});

function loaderOver(rows: unknown[]) {
  const qb: any = new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === 'then') return undefined;
        if (prop === 'getMany') return async () => rows;
        return () => qb;
      },
    },
  );
  const exchangeRates = { getRateOrNull: vi.fn(async () => null) };
  const loader = new TemplateReportRowsLoader(
    { createQueryBuilder: () => qb } as any,
    { findOne: async () => ({ currency: 'EUR' }) } as any,
    exchangeRates as any,
  );
  return { loader, exchangeRates };
}

describe('template report rows', () => {
  it('count a row with no currency in the workspace currency instead of leaving it unrated', async () => {
    const { loader, exchangeRates } = loaderOver([spend('t-1', 'EUR'), spend('t-2', '')]);

    const { rows, missingRates } = await loader.loadReportRows('ws-1', {
      templateId: 'pnl',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-31',
      format: 'pdf',
    } as any);

    expect(rows.map(row => ({ currency: row.originalCurrency, amount: row.amount, unrated: row.unrated }))).toEqual([
      { currency: 'EUR', amount: 100, unrated: false },
      { currency: 'EUR', amount: 100, unrated: false },
    ]);
    expect(missingRates).toEqual([]);
    expect(exchangeRates.getRateOrNull).not.toHaveBeenCalled();
  });
});
