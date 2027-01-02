import { TransactionType } from '@/entities/transaction.entity';
import { CashFlowMapService } from '@/modules/reports/cash-flow-map.service';
import { cashFlowMapToCsv } from '@/modules/reports/cash-flow-map.util';

/**
 * The cash-flow map converts each amount at its own day's rate. A currency
 * without a rate is left out and named, never counted 1:1 and never dropped
 * without a word.
 */

const WORKSPACE = 'ws-1';
const SHOP = 'ACME Store';

function serviceOver(rows: unknown[], rate: (from: string, date?: string) => number | null) {
  const qb: any = new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === 'then') return undefined;
        if (prop === 'getRawMany') return async () => rows;
        return () => qb;
      },
    },
  );
  const exchangeRates = {
    getRateOrNull: vi.fn(async (from: string, _to: string, date?: string) => rate(from, date)),
  };
  const service = new CashFlowMapService(
    { createQueryBuilder: () => qb } as any,
    { find: async () => [{ id: 'cat-1', name: 'Groceries', parentId: null, type: 'expense' }] } as any,
    { findOne: async () => ({ currency: 'EUR' }) } as any,
    exchangeRates as any,
  );
  return { service, exchangeRates };
}

function spent(debit: string, currency: string, date = '2026-01-10') {
  return {
    type: TransactionType.EXPENSE,
    currency,
    amount: debit,
    transactionDate: date,
    categoryId: 'cat-1',
    counterpartyName: SHOP,
    transferPairId: null,
  };
}

const PERIOD = { dateFrom: '2026-01-01', dateTo: '2026-01-31' };

describe('cash-flow map exchange rates', () => {
  it('names the currency it could not convert instead of showing a smaller total', async () => {
    const { service } = serviceOver([spent('10', 'USD'), spent('40', 'CHF')], from =>
      from === 'USD' ? 2 : null,
    );

    const map = await service.getMap(WORKSPACE, PERIOD);

    expect(map.expense.total).toBeNull();
    expect(map.missingRates).toEqual(['CHF']);
  });

  it('counts a row with no currency in the workspace currency, not in another one', async () => {
    const { service, exchangeRates } = serviceOver([spent('100', 'EUR'), spent('100', '')], () => null);

    const map = await service.getMap(WORKSPACE, PERIOD);

    expect(map.expense.total).toBe(200);
    expect(map.missingRates).toEqual([]);
    expect(exchangeRates.getRateOrNull).not.toHaveBeenCalled();
  });

  it('names a code that is no currency instead of counting it as another one', async () => {
    const { service } = serviceOver([spent('100', 'EUR'), spent('100', 'US$')], () => null);

    const map = await service.getMap(WORKSPACE, PERIOD);

    expect(map.expense.total).toBeNull();
    expect(map.missingRates).toEqual(['US$']);
  });

  it('converts each amount at the rate of its own day', async () => {
    const { service, exchangeRates } = serviceOver(
      [spent('10', 'USD', '2026-01-05'), spent('10', 'USD', '2026-01-20')],
      (_from, date) => (date === '2026-01-05' ? 2 : 3),
    );

    const map = await service.getMap(WORKSPACE, PERIOD);

    expect(map.expense.total).toBe(50);
    expect(exchangeRates.getRateOrNull).toHaveBeenCalledWith('USD', 'EUR', '2026-01-05', WORKSPACE);
    expect(map.missingRates).toEqual([]);
  });

  it('draws no flow, map or figure that was computed without the unrated row', async () => {
    const income = {
      ...spent('0', 'EUR'),
      type: TransactionType.INCOME,
      amount: '500',
      categoryId: null,
    };
    const { service } = serviceOver(
      [income, spent('40', 'EUR'), spent('10', 'CHF'), spent('5', 'EUR', '2025-12-10')],
      () => null,
    );

    const map = await service.getMap(WORKSPACE, { ...PERIOD, compare: true });

    expect(map.sankey).toEqual({ nodes: [], links: [] });
    expect(map.treemap).toEqual([]);
    expect(map.income).toEqual({ total: null, sources: [] });
    expect(map.transfers).toBeNull();
    expect(map.expense.categories).toEqual([
      expect.objectContaining({ id: 'cat-1', previousAmount: null, incomplete: true }),
    ]);
  });

  it('marks a category whose refund has no rate: its amount is not the figure', async () => {
    const refund = {
      ...spent('0', 'CHF'),
      type: TransactionType.INCOME,
      amount: '10',
    };
    const { service } = serviceOver([spent('40', 'EUR'), refund], () => null);

    const map = await service.getMap(WORKSPACE, PERIOD);

    expect(map.expense.categories).toEqual([
      expect.objectContaining({ id: 'cat-1', incomplete: true }),
    ]);
  });

  it('gives no amount for a category holding an unrated row, in the JSON or the CSV', async () => {
    const { service } = serviceOver([spent('40', 'EUR'), spent('10', 'CHF')], () => null);

    const map = await service.getMap(WORKSPACE, { ...PERIOD, compare: true });

    expect(map.expense.categories).toEqual([
      expect.objectContaining({ id: 'cat-1', amount: null, previousAmount: null }),
    ]);
    const csv = cashFlowMapToCsv(map, map.currency);
    expect(csv).toContain('"Groceries","",—,—,—');
    expect(csv).toContain('No exchange rate for CHF');
  });
});
