import { describe, expect, it } from 'vitest';
import { applyStatementsFilters, DEFAULT_STATEMENT_FILTERS } from './statement-filters';

const rows = [
  { id: 'mixed', totalDebit: null, totalCredit: null },
  { id: 'large', totalDebit: '900', totalCredit: '0' },
  { id: 'small', totalDebit: '10', totalCredit: '0' },
] as unknown as Parameters<typeof applyStatementsFilters>[0];

const ids = (filters: Partial<typeof DEFAULT_STATEMENT_FILTERS>) =>
  applyStatementsFilters(rows, { ...DEFAULT_STATEMENT_FILTERS, ...filters }).map(row => row.id);

describe('a statement in several currencies', () => {
  it('is skipped by the amount filters', () => {
    expect(ids({ amountMax: 100_000 })).toEqual(['large', 'small']);
    expect(ids({ amountMin: 0 })).toEqual(['large', 'small']);
    expect(ids({ billable: false })).toEqual([]);
  });

  it('sorts last by amount', () => {
    expect(ids({ groupBy: 'amount' })).toEqual(['small', 'large', 'mixed']);
  });
});
