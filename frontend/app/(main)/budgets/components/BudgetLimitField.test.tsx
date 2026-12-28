import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { BudgetLimitField } from './BudgetLimitField';

const data = vi.hoisted(() => ({
  current: {
    currency: 'EUR',
    averagePerMonth: 212,
    months: [
      { month: '2026-09', amount: 200 },
      { month: '2026-10', amount: 224 },
      { month: '2026-11', amount: 80 },
    ],
  } as unknown,
}));

vi.mock('@/app/(main)/categories/hooks/useCategoryDetail', () => ({
  useCategorySummary: () => ({ data: data.current }),
}));
vi.mock('@/app/i18n', () => ({
  useLocale: () => ({ locale: 'en' }),
  useIntlayer: (key: string) =>
    key === 'budgetUsualSpending'
      ? {
          hint: { value: 'Usually {{amount}} a month on {{category}} ({{months}}).' },
          use: { value: 'Use this' },
        }
      : { fieldLimitAmount: { value: 'Limit' } },
}));

const props = {
  value: 0,
  categoryId: 'c1',
  categoryName: 'Groceries',
  currency: 'EUR',
  periodType: 'monthly',
};

describe('BudgetLimitField', () => {
  it('shows the usual month and fills the limit with it on "Use this"', () => {
    const onChange = vi.fn();
    render(<BudgetLimitField {...props} onChange={onChange} />);

    expect(screen.getByText(/Usually €212\.00 a month on Groceries \(Sep–Oct\)\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Use this' }));
    expect(onChange).toHaveBeenCalledWith(212);
  });

  it('reads a limit typed with a decimal comma, not as a whole number (#1816)', () => {
    const onChange = vi.fn();
    render(<BudgetLimitField {...props} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Limit'), { target: { value: '150,50' } });
    expect(onChange).toHaveBeenLastCalledWith(150.5);
  });

  it('says nothing for a weekly budget or another currency', () => {
    const { rerender } = render(<BudgetLimitField {...props} periodType="weekly" onChange={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Use this' })).toBeNull();

    rerender(<BudgetLimitField {...props} currency="USD" onChange={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Use this' })).toBeNull();
  });
});
