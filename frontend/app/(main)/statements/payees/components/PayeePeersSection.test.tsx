// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PayeePeersSection } from './PayeePeersSection';

const peers = vi.hoisted(() => ({ data: undefined as unknown, isPending: false }));

vi.mock('@/app/components/payees/usePayees', () => ({ usePayeePeers: () => peers }));
vi.mock('@/app/components/charts/lazy-charts', () => ({
  LazyPayeeLines: () => <div data-testid="lines" />,
}));
vi.mock('@/app/(main)/dashboard/components/MissingRatesBanner', () => ({
  MissingRatesBanner: ({
    notCounted,
    missing = [],
  }: {
    notCounted: string[];
    missing?: Array<{ firstDay: string }>;
  }) => (
    <div role="status">
      {[...notCounted, ...missing.map(gap => gap.firstDay)].join(',')}
    </div>
  ),
}));
vi.mock('@/app/i18n', () => ({
  useLocale: () => ({ locale: 'en' }),
  useIntlayer: () => ({
    comparisonTitle: { value: 'Compared' },
    comparisonTitlePlain: 'Compared',
    comparisonEmpty: 'Nothing to compare',
  }),
}));
vi.mock('@/app/components/ui/EmptyState', () => ({ EmptyState: () => null }));

const answer = (missingRates: string[]) => ({
  currency: 'EUR',
  direction: 'expense',
  category: null,
  months: ['2026-09'],
  missing: missingRates.map(currency => ({ currency, firstDay: '2026-03-04' })),
  series: [
    { payeeId: 'a', name: 'ACME Store', values: [10], isSelf: true },
    { payeeId: 'b', name: 'Other Shop', values: [20], isSelf: false },
  ],
  missingRates,
});

describe('PayeePeersSection', () => {
  it('draws no lines, only the currencies to rate, while some have no rate', () => {
    peers.data = answer(['XTS']);
    render(<PayeePeersSection payeeId="a" />);

    expect(screen.getByRole('status').textContent).toBe('XTS,2026-03-04');
    expect(screen.queryByTestId('lines')).toBeNull();
  });

  it('draws the lines when every row converted', () => {
    peers.data = answer([]);
    render(<PayeePeersSection payeeId="a" />);

    expect(screen.getByTestId('lines')).toBeInTheDocument();
  });
});
