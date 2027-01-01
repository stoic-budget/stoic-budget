// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NetWorthData } from '@/app/(main)/net-worth/hooks/useNetWorth';
import { HoldingsTotal } from './HoldingsTotal';

const held = vi.hoisted(() => ({
  crypto: 0 as number | null,
  accounts: [] as Array<{ value: number | null }>,
  investmentsFailed: false,
  metals: [] as Array<{ value: number | null }>,
}));

vi.mock('@/app/(main)/net-worth/hooks/useInvestments', () => ({
  useInvestments: () => ({
    accounts: held.accounts,
    isPending: false,
    error: held.investmentsFailed,
  }),
}));
vi.mock('@/app/(main)/net-worth/hooks/useMetals', () => ({
  useMetals: () => ({ summary: { byMetal: held.metals }, isPending: false }),
}));
vi.mock('../hooks/useCryptoValue', () => ({
  useCryptoValue: () => ({ value: held.crypto, isPending: false }),
}));
vi.mock('@/app/(main)/dashboard/components/MissingRatesBanner', () => ({
  MissingRatesBanner: () => null,
}));
vi.mock('@/app/i18n', async () => {
  const { autoDictionary } = await import('@/app/components/dashboard/__tests__/intlayer-mock');
  return { useIntlayer: () => autoDictionary({ nav: autoDictionary({}) }) };
});

const data = { currency: 'USD', properties: [], missing: [] } as unknown as NetWorthData;
const block = () => screen.queryByTestId('holdings-total');

describe('HoldingsTotal', () => {
  beforeEach(() => {
    held.crypto = 0;
    held.accounts = [];
    held.investmentsFailed = false;
    held.metals = [];
  });

  it('adds crypto, accounts and metals into one figure', () => {
    held.crypto = 100;
    held.accounts = [{ value: 20 }, { value: 30 }];
    held.metals = [{ value: 5 }];
    render(<HoldingsTotal data={data} locale="en" />);
    expect(block()?.textContent).toContain('$155.00');
    expect(screen.getByTestId('holdings-part-brokerage').textContent).toContain('$50.00');
  });

  it('says nothing while nothing is held anywhere', () => {
    render(<HoldingsTotal data={data} locale="en" />);
    expect(block()).toBeNull();
  });

  it('leaves the total unknown while one part has no rate, never counting it as zero', () => {
    held.crypto = 100;
    held.accounts = [{ value: null }];
    render(<HoldingsTotal data={data} locale="en" />);
    expect(screen.getByTestId('holdings-part-brokerage').textContent).toContain('—');
    expect(block()?.querySelector('.seneca-figure__value')?.textContent).toBe('—');
  });

  it('leaves the total unknown when the accounts could not be read', () => {
    held.crypto = 100;
    held.investmentsFailed = true;
    render(<HoldingsTotal data={data} locale="en" />);
    expect(block()?.querySelector('.seneca-figure__value')?.textContent).toBe('—');
  });
});
