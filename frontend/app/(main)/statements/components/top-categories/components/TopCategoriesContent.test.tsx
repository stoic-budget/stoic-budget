// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TopCategoriesContent } from './TopCategoriesContent';

vi.mock('@/app/(main)/dashboard/components/MissingRatesBanner', () => ({
  MissingRatesBanner: ({
    notCounted,
    missing = [],
  }: {
    notCounted: string[];
    missing?: { firstDay: string }[];
  }) => (
    <div role="status" data-days={missing.map(gap => gap.firstDay).join(',')}>
      {notCounted.join(',')}
    </div>
  ),
}));
vi.mock('./TopCategoriesStatCards', () => ({
  TopCategoriesStatCards: () => <div data-testid="cards" />,
}));
vi.mock('./TopCategoriesLeaderboard', () => ({
  TopCategoriesLeaderboard: () => <div data-testid="rows" />,
}));
vi.mock('./TopCategoriesDrillDown', () => ({ TopCategoriesDrillDown: () => null }));
vi.mock('@/app/(main)/statements/components/analytics/flow/AnalyticsFlowSection', () => ({
  AnalyticsFlowSection: () => null,
}));

const vm = (unrated: string[], totals: object | null = {}, failed = false, loading = false) =>
  ({
    unrated,
    loading,
    labels: { loadError: 'Could not load' },
    failed,
    activeFlowType: 'expense',
    totals,
    comparison: null,
    sortedAggregatedRows: [],
    workspaceCurrency: 'EUR',
  }) as never;

const renderWith = (
  unrated: string[],
  totals: object | null = {},
  failed = false,
  loading = false,
) =>
  render(<TopCategoriesContent vm={vm(unrated, totals, failed, loading)} viewMode="table" month={new Date(2026, 9, 1)} />);

describe('TopCategoriesContent', () => {
  it('shows no totals or rows, only the currencies to rate, while some have no rate', () => {
    renderWith(['XTS']);

    expect(screen.getByRole('status').textContent).toBe('XTS');
    expect(screen.queryByTestId('cards')).toBeNull();
    expect(screen.queryByTestId('rows')).toBeNull();
  });

  it('hands the banner the days a rate is missing for', () => {
    render(
      <TopCategoriesContent
        vm={
          { ...(vm(['XTS']) as object), missing: [{ currency: 'XTS', firstDay: '2026-03-04' }] } as never
        }
        viewMode="table"
        month={new Date(2026, 9, 1)}
      />,
    );

    expect(screen.getByRole('status')).toHaveAttribute('data-days', '2026-03-04');
  });

  it('shows the totals and rows when every record converted', () => {
    renderWith([]);

    expect(screen.getByTestId('cards')).toBeInTheDocument();
    expect(screen.getByTestId('rows')).toBeInTheDocument();
  });

  it('shows no figures while the server answers no total, even with no currency named', () => {
    renderWith([], null);

    expect(screen.queryByTestId('cards')).toBeNull();
    expect(screen.queryByTestId('rows')).toBeNull();
  });

  it('says the load failed instead of showing an empty panel', () => {
    renderWith([], {}, true);

    expect(screen.getByRole('alert').textContent).toBe('Could not load');
    expect(screen.queryByTestId('rows')).toBeNull();
  });

  it('shows neither figures nor a rates banner while the answer is still loading', () => {
    renderWith([], null, false, true);

    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByTestId('cards')).toBeNull();
    expect(screen.queryByTestId('rows')).toBeNull();
  });
});
