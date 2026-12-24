import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { cryptoSummary } from '@/app/test/fixtures/contracts';
import { PortfolioSummary } from './PortfolioSummary';

vi.mock('@/app/components/charts/lazy-charts', () => ({ LazyNetWorthArea: () => null }));

const labels = {
  sinceYesterday: 'since yesterday',
  historyEmpty: 'No history yet',
  unrealized: 'Unrealized',
  costBasis: 'Cost basis',
  income: 'In',
  expense: 'Out',
};
const show = (overrides: Parameters<typeof cryptoSummary>[0] = {}) =>
  render(
    <PortfolioSummary
      summary={cryptoSummary(overrides)}
      history={null}
      labels={labels}
      locale="en"
      money={value => String(value)}
      historyDays={30}
      onHistoryDaysChange={() => undefined}
    />,
  );

/** With no USD rate the values are USD at face value, and the card says so (#787). */
describe('PortfolioSummary and a missing rate', () => {
  it('names USD with the way to set a rate', () => {
    show({ missingRates: ['USD'] });

    expect(screen.getByRole('status')).toHaveTextContent('USD');
  });

  it('prefills the earliest day a rate is missing for', () => {
    show({ missingRates: ['USD'], missing: [{ currency: 'USD', firstDay: '2026-03-04' }] });

    expect(screen.getByRole('link')).toHaveAttribute('href', '/settings/profile?tab=data&section=exchange-rates&day=2026-03-04');
  });

  it('names a currency only the chart lacks a rate for', () => {
    render(
      <PortfolioSummary
        summary={cryptoSummary()}
        history={{ currency: 'EUR', series: [], missingRates: ['USD'] }}
        labels={labels}
        locale="en"
        money={value => String(value)}
        historyDays={30}
        onHistoryDaysChange={() => undefined}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('USD');
  });

  it('says nothing while the rate is known', () => {
    show();

    expect(screen.queryByRole('status')).toBeNull();
  });
});

/** Imported rows waiting for a coin or its price leave a side incomplete: it says which coin. */
describe('PortfolioSummary and rows waiting for a coin', () => {
  it('shows the side as unknown and names the coin and what it waits for', () => {
    show({
      income: null,
      expense: null,
      flowsWaiting: {
        income: [{ asset: 'TON', waitsFor: 'coin' }],
        expense: [
          { asset: 'TON', waitsFor: 'coin' },
          { asset: 'ZZQ', waitsFor: 'price' },
        ],
      },
    });

    expect(screen.getAllByText('Without TON: choose the coin')).toHaveLength(1);
    expect(
      screen.getByText('Without TON: choose the coin · Without ZZQ: no price yet'),
    ).toBeInTheDocument();
  });
});
