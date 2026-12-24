// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { TransactionsOverview } from '@/app/lib/contracts';
import { OverviewPies } from './OverviewPies';

const NOTES: Record<string, string> = {
  incomeNotInPie: 'Income {{amount}} is not in this pie',
  refundsNotInPie: 'Refunds above what was spent, {{amount}} ({{categories}}), are not in this pie',
};
vi.mock('@/app/i18n', () => ({
  useLocale: () => ({ locale: 'en' }),
  useIntlayer: () =>
    new Proxy(
      {},
      {
        get: (_, key: string) => {
          const value = NOTES[key] ?? key;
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
  netRefunds: TransactionsOverview['netRefunds'] = [],
): TransactionsOverview => ({
  currency: 'EUR',
  missing,
  categories: [{ key: 'food', name: 'Food', value: 40 }],
  income,
  netRefunds,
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
    // In the locale, whole as there are no cents.
    expect(pie).toHaveTextContent('Income €1,500 is not in this pie');

    rerender(<OverviewPies overview={overview([], 0)} formatAmount={value => `€${value}`} />);
    expect(screen.queryByText(/is not in this pie/)).toBeNull();
  });

  it('leaves the income to the list while a filter is on, so two income figures never disagree', () => {
    render(<OverviewPies overview={overview([], 2000)} formatAmount={String} filtered />);

    expect(screen.queryByText(/is not in this pie/)).toBeNull();
  });

  it('names income under one unit in cents, never as €0', () => {
    render(<OverviewPies overview={overview([], 0.4)} formatAmount={() => '€0'} />);

    expect(screen.getByText('Income €0.40 is not in this pie')).toBeInTheDocument();
  });

  it('names refunds larger than their spending, with their total and categories', () => {
    const clothing = 30;
    const travel = 15.5; // together €45.50: cents shown, as there are some
    render(
      <OverviewPies
        overview={overview([], 0, [
          { key: 'clothing', name: 'Clothing', value: clothing },
          { key: 'travel', name: 'Travel', value: travel },
        ])}
        formatAmount={String}
        filtered
      />,
    );

    // Even under a filter: it is about the pie itself, not the rows in the list.
    expect(
      screen.getByText(
        'Refunds above what was spent, €45.50 (Clothing and Travel), are not in this pie',
      ),
    ).toBeInTheDocument();
  });

  it('names no refunds while a rate is missing, as it draws no pie', () => {
    render(
      <OverviewPies
        overview={overview([{ currency: 'XTS', firstDay: '2026-10-03' }], null, [
          { key: 'clothing', name: 'Clothing', value: 30 },
        ])}
        formatAmount={String}
      />,
    );

    expect(screen.queryByText(/Refunds/)).toBeNull();
  });
});
