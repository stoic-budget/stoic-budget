// @vitest-environment jsdom
import { renderWithQuery } from '@/app/test/query-wrapper';
import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ get: vi.fn() }));
const templates: Record<string, string> = {
  thresholdProgress: '{turnover} of {threshold} - {percent}%',
  thresholdMissingRates: 'No rate for {currencies}',
};

vi.mock('@/app/lib/api', () => ({ default: api }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/i18n', () => ({
  useLocale: () => ({ locale: 'en' }),
  useIntlayer: () =>
    new Proxy(
      {},
      {
        get: (_target, key) => {
          const text = templates[String(key)] ?? String(key);
          return { value: text, toString: () => text };
        },
      },
    ),
}));

import { TaxThresholdCard } from './TaxThresholdCard';

const status = (over: Record<string, unknown>) => ({
  threshold: 90000,
  turnover: 1000,
  currency: 'GBP',
  percentUsed: 1.11,
  periodStart: '2026-01-01',
  periodEnd: '2026-12-31',
  window: '2026',
  missingRateCurrencies: [],
  missing: [],
  ...over,
});

describe('TaxThresholdCard', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows a dash and the currencies, with no bar, while a sale has no rate', async () => {
    api.get.mockResolvedValue({
      data: status({
        turnover: null,
        percentUsed: null,
        missingRateCurrencies: ['USD'],
        missing: [{ currency: 'USD', firstDay: '2026-03-04' }],
      }),
    });
    renderWithQuery(<TaxThresholdCard />);

    expect(await screen.findByText('No rate for USD')).toBeInTheDocument();
    // The way out sits beside the explanation, not only on another page.
    expect(screen.getByRole('link', { name: 'setRateForDay' })).toHaveAttribute(
      'href',
      '/settings/profile?tab=data&section=exchange-rates&day=2026-03-04',
    );
    expect(screen.getAllByText('—')).toHaveLength(2);
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('shows the figure and the bar when every sale is priced', async () => {
    api.get.mockResolvedValue({ data: status({}) });
    renderWithQuery(<TaxThresholdCard />);

    expect(await screen.findByRole('progressbar')).toBeInTheDocument();
    expect(screen.queryByText(/No rate for/)).toBeNull();
  });
});
