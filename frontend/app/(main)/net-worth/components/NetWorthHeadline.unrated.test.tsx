// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { NetWorthData } from '../hooks/useNetWorth';
import { NetWorthHeadline } from './NetWorthHeadline';

vi.mock('@/app/i18n', async () => {
  const { autoDictionary, value } = await import(
    '@/app/components/dashboard/__tests__/intlayer-mock'
  );
  return {
    useIntlayer: () =>
      autoDictionary({
        allTimeHighUnknown: value('All-time high: —, no exchange rate for {{currencies}}'),
        firstRateCarried: value('Before {{date}}, {{currency}} is valued at its first stored rate'),
      }),
    useLocale: () => ({ locale: 'en' }),
  };
});
vi.mock('../net-worth-display', () => ({ useNetWorthDisplay: () => ({ allTimeHigh: true }) }));
vi.mock('./NetWorthChart', () => ({ NetWorthChart: () => null }));
vi.mock('./NoRateNote', () => ({ NoRateNote: () => null }));
vi.mock('./UnpricedHoldingsNote', () => ({ UnpricedHoldingsNote: () => null }));
vi.mock('./LeftOutAccountsNote', () => ({ LeftOutAccountsNote: () => null }));
vi.mock('@/app/(main)/dashboard/components/MissingRatesBanner', async importActual => ({
  ...(await importActual<typeof import('@/app/(main)/dashboard/components/MissingRatesBanner')>()),
  MissingRatesBanner: ({
    notCounted,
    missing = [],
  }: {
    notCounted: string[];
    missing?: Array<{ firstDay: string }>;
  }) =>
    // As the real banner: nothing at all when no currency is named.
    notCounted.length + missing.length === 0 ? null : (
      <div role="alert">{[...notCounted, ...missing.map(gap => gap.firstDay)].join(', ')}</div>
    ),
}));

const data = {
  from: '2026-01-01',
  to: '2026-03-31',
  currency: 'USD',
  current: null,
  previous: 100,
  change: null,
  changePercent: null,
  assetsTotal: null,
  liabilitiesTotal: null,
  series: [
    { date: '2026-01-01', value: 100, assets: 100, liabilities: 0 },
    { date: '2026-03-31', value: null, assets: null, liabilities: null },
  ],
  highestPoint: null,
  missingRates: ['XTS'],
  missing: [{ currency: 'XTS', firstDay: '2026-03-04' }],
  allTimeHighMissing: [],
  firstQuoteCarried: [],
  excluded: [],
  accountsLeftOut: 0,
} as unknown as NetWorthData;

describe('NetWorthHeadline without a rate', () => {
  it('shows a dash for the total and names the currency', () => {
    render(
      <NetWorthHeadline data={data} inMetal={null} denominate={null} view="performance" locale="en" />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('XTS, 2026-03-04');
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
    expect(screen.queryByText('$0')).not.toBeInTheDocument();
  });
});

describe('NetWorthHeadline with every figure known (#1790)', () => {
  const known = {
    ...data,
    current: 100,
    change: 0,
    assetsTotal: 100,
    liabilitiesTotal: 0,
    series: [
      { date: '2026-01-01', value: 100, assets: 100, liabilities: 0 },
      { date: '2026-03-31', value: 100, assets: 100, liabilities: 0 },
    ],
  } as unknown as NetWorthData;

  it('says nothing about rates when nothing was left out', () => {
    render(
      <NetWorthHeadline
        data={{ ...known, missingRates: [], missing: [] }}
        inMetal={null}
        denominate={null}
        view="performance"
        locale="en"
      />,
    );

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText(/missingRates/)).not.toBeInTheDocument();
  });

  it('names a currency really left out in words, with its day, not in a tooltip', () => {
    const { container } = render(
      <NetWorthHeadline data={known} inMetal={null} denominate={null} view="performance" locale="en" />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('XTS, 2026-03-04');
    // A phone cannot hover: the currency never waits in a `title`.
    expect(container.querySelector('[title*="XTS"]')).toBeNull();
  });
});

describe('NetWorthHeadline notes beside their figures (#1790)', () => {
  const counted = {
    ...data,
    current: 100,
    change: 0,
    assetsTotal: 100,
    liabilitiesTotal: 0,
    series: [{ date: '2026-03-31', value: 100, assets: 100, liabilities: 0 }],
    missingRates: [],
    missing: [],
    allTimeHigh: null,
  } as unknown as NetWorthData;

  it('gives the all-time high a dash and the reason when a day before the window has no rate', () => {
    render(
      <NetWorthHeadline
        data={{ ...counted, allTimeHighMissing: [{ currency: 'XTS', firstDay: '2025-01-05' }] }}
        inMetal={null}
        denominate={null}
        view="performance"
        locale="en"
      />,
    );

    expect(screen.getByText(/All-time high: —, no exchange rate for XTS/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says which currency is valued at a first rate stored later, and from when', () => {
    render(
      <NetWorthHeadline
        data={{ ...counted, firstQuoteCarried: [{ currency: 'XTS', firstQuote: '2025-10-25' }] }}
        inMetal={null}
        denominate={null}
        view="performance"
        locale="en"
      />,
    );

    expect(screen.getByText(/XTS is valued at its first stored rate/)).toHaveTextContent('2025');
    expect(screen.queryByText(/no exchange rate/)).not.toBeInTheDocument();
  });
});
