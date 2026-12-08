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
