import { describe, expect, it } from 'vitest';
import { chartRowsOf } from '../../shared-analytics.utils';
import { createCategoryAggregateRows } from '../../top-categories.utils';
import { computeAggregatedRows } from './useTopSpendersAggregation';

const rec = (over: Record<string, unknown>) => ({
  id: 'r',
  flowType: 'spend',
  sourceChannel: 'statement',
  sourceType: 'statement',
  category: 'Shopping',
  company: 'ACME Bank',
  amount: 10,
  dateValue: '2026-02-10',
  currencyValue: 'EUR',
  ...over,
});
const rows = [rec({ id: 'a', currencyValue: 'USD', amount: 9 }), rec({ id: 'b', amount: 10 })];

describe('the rows of a bar chart', () => {
  it('categories: converted USD and EUR rows of one category are one bar in the workspace currency', () => {
    const bars = chartRowsOf(rows, [], 'EUR', records => createCategoryAggregateRows(records as never));
    expect(bars.map(row => [row.currency, row.total])).toEqual([['EUR', 19]]);
  });

  it('spenders: the same', () => {
    const bars = chartRowsOf(rows, [], 'EUR', records => computeAggregatedRows(records as never, 'EUR'));
    expect(bars.map(row => [row.currency, row.total])).toEqual([['EUR', 19]]);
  });

  it('shows no bars while a currency has no rate', () => {
    expect(chartRowsOf(rows, ['USD'], 'EUR', records => [...records])).toEqual([]);
  });
});

describe('table order follows the converted worth', () => {
  it('a row in yen with a bigger face value does not outrank a bigger row in euros', async () => {
    const { sortRowsByConverted } = await import('../../shared-analytics.utils');
    const own = [
      { id: 'jpy', total: 1500, average: 1500 },
      { id: 'eur', total: 20, average: 20 },
    ];
    const worth = [
      { id: 'jpy', total: 9, average: 9 },
      { id: 'eur', total: 20, average: 20 },
    ];
    const byTotal = (rows: typeof own) => [...rows].sort((a, b) => b.total - a.total);
    expect(sortRowsByConverted(own, worth, byTotal, 'total').map(row => row.id)).toEqual(['eur', 'jpy']);
    expect(sortRowsByConverted(own, worth, byTotal, 'total')[1].total).toBe(1500);
  });
});
