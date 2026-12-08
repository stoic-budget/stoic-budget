import { describe, expect, it } from 'vitest';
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
  ...over,
});
const inWorkspaceCurrency = (rows: Array<Record<string, unknown>>) =>
  rows.map(row => ({ ...row, currencyValue: 'EUR' }));

describe('bar chart rows merge converted amounts under the workspace currency', () => {
  it('categories: a USD row and a EUR row of one category are one bar', () => {
    const rows = [rec({ id: 'a', currencyValue: 'USD', amount: 9 }), rec({ id: 'b', currencyValue: 'EUR', amount: 10 })];
    expect(createCategoryAggregateRows(rows as never)).toHaveLength(2);
    const merged = createCategoryAggregateRows(inWorkspaceCurrency(rows) as never);
    expect(merged.map(row => [row.currency, row.total])).toEqual([['EUR', 19]]);
  });

  it('spenders: the same', () => {
    const rows = [rec({ id: 'a', currencyValue: 'USD', amount: 9 }), rec({ id: 'b', currencyValue: 'EUR', amount: 10 })];
    const merged = computeAggregatedRows(inWorkspaceCurrency(rows) as never, 'EUR');
    expect(merged.map(row => [row.currency, row.total])).toEqual([['EUR', 19]]);
  });
});
