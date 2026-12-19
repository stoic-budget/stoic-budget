import { describe, expect, it } from 'vitest';
import type { BudgetItem } from '../hooks/useBudgetsPage';
import { monthlyBudgetTotal } from './income-line';

const budget = (patch: Partial<BudgetItem>): BudgetItem =>
  ({
    id: 'b',
    name: 'Groceries',
    categoryId: 'c',
    limitAmount: 100,
    spentAmount: 0,
    percentUsed: 0,
    currency: 'EUR',
    periodType: 'monthly',
    createdAt: '2026-12-01',
    ...patch,
  }) as BudgetItem;

describe('monthlyBudgetTotal', () => {
  it('adds the monthly budgets, with rollover, and leaves the other periods out', () => {
    const rows = [
      budget({ limitAmount: 400, availableAmount: 450 }),
      budget({ limitAmount: 200 }),
      budget({ limitAmount: 900, periodType: 'annual' }),
      budget({ limitAmount: 50, isActive: false }),
    ];
    expect(monthlyBudgetTotal(rows, 'EUR')).toEqual({ total: 650, count: 2 });
  });

  it('uses the converted limit for another currency, and is unknown without one', () => {
    expect(
      monthlyBudgetTotal([budget({ currency: 'USD', limitAmount: 100, limitAmountWorkspace: 92 })], 'EUR'),
    ).toEqual({ total: 92, count: 1 });
    expect(monthlyBudgetTotal([budget({ currency: 'USD' })], 'EUR')).toEqual({
      total: null,
      count: 1,
    });
  });

  it('counts nothing when there are no monthly budgets', () => {
    expect(monthlyBudgetTotal([budget({ periodType: 'weekly' })], 'EUR')).toEqual({
      total: 0,
      count: 0,
    });
  });
});
