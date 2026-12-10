// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { NetWorthData } from '../hooks/useNetWorth';
import { NetWorthHeadline } from './NetWorthHeadline';

vi.mock('@/app/i18n', async () => {
  const { autoDictionary } = await import('@/app/components/dashboard/__tests__/intlayer-mock');
  return { useIntlayer: () => autoDictionary({}), useLocale: () => ({ locale: 'en' }) };
});
vi.mock('../net-worth-display', () => ({ useNetWorthDisplay: () => ({}) }));
vi.mock('./NetWorthChart', () => ({ NetWorthChart: () => null }));
vi.mock('./NoRateNote', () => ({ NoRateNote: () => null }));
vi.mock('./UnpricedHoldingsNote', () => ({ UnpricedHoldingsNote: () => null }));
vi.mock('./LeftOutAccountsNote', () => ({ LeftOutAccountsNote: () => null }));
vi.mock('@/app/(main)/dashboard/components/MissingRatesBanner', () => ({
  MissingRatesBanner: ({
    notCounted,
    missing = [],
  }: {
    notCounted: string[];
    missing?: Array<{ firstDay: string }>;
  }) => <div role="alert">{[...notCounted, ...missing.map(gap => gap.firstDay)].join(', ')}</div>,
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
