// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_STATEMENT_FILTERS,
  loadStatementFilters,
  STATEMENT_FILTERS_STORAGE_KEY,
} from './statement-filters';

const saved = (filters: Record<string, unknown>) => {
  localStorage.setItem(STATEMENT_FILTERS_STORAGE_KEY, JSON.stringify(filters));
  return loadStatementFilters();
};

describe('filters saved in the browser', () => {
  beforeEach(() => localStorage.clear());

  it.each(['expense', 'expense_report', 'chat', 'trip', 'task'])(
    'reads the removed type %s as Any and keeps the rest',
    type => {
      expect(saved({ type, keywords: 'acme' })).toEqual({
        ...DEFAULT_STATEMENT_FILTERS,
        keywords: 'acme',
      });
    },
  );

  it.each(['receipt', 'pdf', 'xlsx', 'csv', 'image'])('keeps the type %s', type => {
    expect(saved({ type }).type).toBe(type);
  });

  it('is off for subscriptions in filters saved before the switch', () => {
    expect(saved({ type: null }).subscription).toBe(false);
  });
});
