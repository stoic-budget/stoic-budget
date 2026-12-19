// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BudgetItem } from '../hooks/useBudgetsPage';
import { BudgetIncomeLine } from './BudgetIncomeLine';

const state = vi.hoisted(() => ({
  income: 2150 as number | null,
  data: true,
  shifted: false,
}));

vi.mock('@/app/i18n', () => ({
  useLocale: () => ({ locale: 'en' }),
  useIntlayer: () =>
    new Proxy({}, { get: (_, key: string) => ({ value: key, toString: () => key }) }),
}));
vi.mock('@/app/hooks/useDashboard', () => ({
  useDashboard: () => ({
    data: state.data
      ? {
          snapshot: { income30d: state.income, currency: 'EUR' },
          effectiveEndDate: state.shifted ? '2026-11-30' : undefined,
        }
      : undefined,
  }),
}));

const budget = (limitAmount: number): BudgetItem =>
  ({
    id: String(limitAmount),
    limitAmount,
    currency: 'EUR',
    periodType: 'monthly',
  }) as BudgetItem;

describe('BudgetIncomeLine', () => {
  beforeEach(() => {
    state.income = 2150;
    state.data = true;
    state.shifted = false;
  });

  it('puts income, what the budgets hold and the rest on one line', () => {
    render(<BudgetIncomeLine budgets={[budget(1000), budget(600)]} />);
    const line = screen.getByText(/income/).textContent ?? '';
    expect(line).toContain('€2,150');
    expect(line).toContain('inBudgets €1,600');
    expect(line).toContain('free €550');
  });

  it('says so, not a negative number, when the budgets are larger than the income', () => {
    render(<BudgetIncomeLine budgets={[budget(2500)]} />);
    const line = screen.getByText(/income/).textContent ?? '';
    expect(line).toContain('over €350');
    expect(line).not.toContain('-');
  });

  it('asks for nothing before income arrives', () => {
    state.income = 0;
    render(<BudgetIncomeLine budgets={[budget(1000)]} />);
    expect(screen.getByText('none')).toBeTruthy();
  });

  it('says no income yet when the dashboard fell back to an earlier month', () => {
    state.shifted = true;
    state.income = 3000;
    render(<BudgetIncomeLine budgets={[budget(1000)]} />);
    expect(screen.getByText('none')).toBeTruthy();
  });

  it('dashes what has no rate, and shows nothing without monthly budgets', () => {
    state.income = null;
    const { container, rerender } = render(<BudgetIncomeLine budgets={[budget(1000)]} />);
    expect(container.textContent).toContain('income —');
    rerender(<BudgetIncomeLine budgets={[]} />);
    expect(container.textContent).toBe('');
  });
});
