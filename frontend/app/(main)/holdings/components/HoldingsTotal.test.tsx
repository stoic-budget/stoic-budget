// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NetWorthData } from '@/app/(main)/net-worth/hooks/useNetWorth';
import { HoldingsTotal } from './HoldingsTotal';

const held = vi.hoisted(() => ({
  crypto: 0 as number | null,
  accounts: [] as Array<{ value: number | null; holdings?: unknown[] }>,
  investmentsFailed: false,
  metals: [] as Array<{ value: number | null }>,
  metalsFailed: false,
  unpriced: [] as string[],
}));

vi.mock('@/app/(main)/net-worth/hooks/useInvestments', () => ({
  useInvestments: () => ({
    accounts: held.accounts,
    isPending: false,
    error: held.investmentsFailed,
  }),
}));
vi.mock('@/app/(main)/net-worth/hooks/useMetals', () => ({
  useMetals: () => ({
    summary: held.metalsFailed ? null : { byMetal: held.metals },
    isPending: false,
  }),
}));
vi.mock('../hooks/useCryptoValue', () => ({
  useCryptoValue: () => ({ value: held.crypto, unpriced: held.unpriced, isPending: false }),
}));
vi.mock('@/app/(main)/dashboard/components/MissingRatesBanner', () => ({
  MissingRatesBanner: () => null,
}));
vi.mock('@/app/i18n', async () => {
  const { autoDictionary, value } = await import(
    '@/app/components/dashboard/__tests__/intlayer-mock'
  );
  return {
    useIntlayer: () =>
      autoDictionary({ nav: autoDictionary({}), notPriced: value('Not counted: {{names}}') }),
  };
});

const data = { currency: 'USD', properties: [], missing: [] } as unknown as NetWorthData;
const holding = (name: string) => ({ name, symbol: name, pricedAt: null, price: 0 });
const block = () => screen.queryByTestId('holdings-total');

describe('HoldingsTotal', () => {
  beforeEach(() => {
    held.crypto = 0;
    held.accounts = [];
    held.investmentsFailed = false;
    held.metals = [];
    held.metalsFailed = false;
    held.unpriced = [];
  });

  it('adds crypto, accounts and metals into one figure', () => {
    held.crypto = 100;
    held.accounts = [
      { value: 20, holdings: [] },
      { value: 30, holdings: [] },
    ];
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
    held.accounts = [{ value: null, holdings: [] }];
    render(<HoldingsTotal data={data} locale="en" />);
    expect(screen.getByTestId('holdings-part-brokerage').textContent).toContain('—');
    expect(block()?.querySelector('.seneca-figure__value')?.textContent).toBe('—');
  });

  it('names what has no price and so is not in the total', () => {
    held.metals = [{ value: 10 }];
    held.unpriced = ['ZZQX'];
    held.accounts = [{ value: 0, holdings: [holding('ACME.US')] }];
    render(<HoldingsTotal data={data} locale="en" />);
    expect(block()?.textContent).toContain('Not counted: ZZQX, ACME.US');
  });

  it('is there for a coin with no price even when nothing else is held', () => {
    held.unpriced = ['ZZQX'];
    render(<HoldingsTotal data={data} locale="en" />);
    expect(block()?.textContent).toContain('ZZQX');
  });

  it('shows a kind with nothing in it as zero, not as unknown', () => {
    held.metals = [{ value: 10 }];
    render(<HoldingsTotal data={data} locale="en" />);
    expect(screen.getByTestId('holdings-part-brokerage').textContent).toContain('$0.00');
  });

  it('leads from the crypto part to the crypto page', () => {
    held.crypto = 100;
    render(<HoldingsTotal data={data} locale="en" />);
    expect(screen.getByRole('link').getAttribute('href')).toBe('/crypto');
  });

  it('leaves the total unknown when crypto or metals could not be read', () => {
    held.crypto = null;
    held.metals = [{ value: 10 }];
    const view = render(<HoldingsTotal data={data} locale="en" />);
    expect(block()?.querySelector('.seneca-figure__value')?.textContent).toBe('—');
    view.unmount();

    held.crypto = 100;
    held.metalsFailed = true;
    render(<HoldingsTotal data={data} locale="en" />);
    expect(block()?.querySelector('.seneca-figure__value')?.textContent).toBe('—');
  });

  it('leaves the total unknown when the accounts could not be read', () => {
    held.crypto = 100;
    held.investmentsFailed = true;
    render(<HoldingsTotal data={data} locale="en" />);
    expect(block()?.querySelector('.seneca-figure__value')?.textContent).toBe('—');
  });
});
