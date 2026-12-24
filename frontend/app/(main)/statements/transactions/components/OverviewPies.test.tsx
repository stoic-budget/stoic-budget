// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { TransactionsOverview } from '@/app/lib/contracts';
import { OverviewPies } from './OverviewPies';

const INCOME_NOTE = 'Income {{amount}} is not in this pie';
vi.mock('@/app/i18n', () => ({
  useIntlayer: () =>
    new Proxy(
      {},
      {
        get: (_, key: string) => {
          const value = key === 'incomeNotInPie' ? INCOME_NOTE : key;
          return { value, toString: () => value };
        },
      },
    ),
}));
vi.mock('@/app/lib/use-category-name', () => ({ useCategoryName: () => (name: string) => name }));
vi.mock('@/app/components/charts/lazy-charts', () => ({
  LazyCategoryDonut: () => <div data-testid="donut" />,
}));
vi.mock('@/app/(main)/dashboard/components/MissingRatesBanner', () => ({
  MissingRatesBanner: ({ missing = [] }: { missing?: TransactionsOverview['missing'] }) =>
    missing.length > 0 ? (
      <div role="status" data-days={missing.map(gap => gap.firstDay).join(',')}>
        {missing.map(gap => gap.currency).join(',')}
      </div>
    ) : null,
}));

const overview = (
  missing: TransactionsOverview['missing'],
  income: number | null = 0,
): TransactionsOverview => ({
  currency: 'EUR',
  missing,
  categories: [{ key: 'food', name: 'Food', value: 40 }],
  income,
  sources: [],
  destinations: [],
  months: [],
});

describe('OverviewPies', () => {
  it('shows no pie, only the currencies to rate, while rows are left out', () => {
    render(
      <OverviewPies
        overview={overview([{ currency: 'XTS', firstDay: '2026-10-03' }])}
        formatAmount={String}
      />,
    );

    expect(screen.getByRole('status').textContent).toBe('XTS');
    expect(screen.getByRole('status')).toHaveAttribute('data-days', '2026-10-03');
    expect(screen.queryByTestId('donut')).toBeNull();
  });

  it('says nothing when every row was counted', () => {
    render(<OverviewPies overview={overview([])} formatAmount={String} />);

    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getAllByTestId('donut')).toHaveLength(1);
  });

  it('titles the category pie as spending, so income is not read into it', () => {
    render(<OverviewPies overview={overview([])} formatAmount={String} />);

    expect(screen.getByRole('region', { name: 'spendingByCategory' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'categories' })).toBeNull();
  });

  it('names the income the spending pie leaves out, and only when there is some', () => {
    const salary = 1500;
    const { rerender } = render(
      <OverviewPies overview={overview([], salary)} formatAmount={value => `€${value}`} />,
    );

    const pie = screen.getByRole('region', { name: 'spendingByCategory' });
    expect(pie).toHaveTextContent(`Income €${salary} is not in this pie`);

    rerender(<OverviewPies overview={overview([], 0)} formatAmount={value => `€${value}`} />);
    expect(screen.queryByText(/is not in this pie/)).toBeNull();
  });
});
