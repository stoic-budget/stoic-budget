// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { TransactionsOverview } from '@/app/lib/contracts';
import { OverviewPies } from './OverviewPies';

vi.mock('@/app/i18n', () => ({
  useIntlayer: () =>
    new Proxy({}, { get: (_, key: string) => ({ value: key, toString: () => key }) }),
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

const overview = (missing: TransactionsOverview['missing']): TransactionsOverview => ({
  currency: 'EUR',
  missing,
  categories: [{ key: 'food', name: 'Food', value: 40 }],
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
});
