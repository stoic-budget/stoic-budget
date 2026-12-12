import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { InvestmentAccount, InvestmentHolding } from '../hooks/useInvestments';
import type { MetalLot } from '../hooks/useMetals';
import { NoRateNote } from './NoRateNote';

const hookMock = vi.hoisted(() => ({
  accounts: [] as InvestmentAccount[],
  lots: [] as MetalLot[],
  lotsMissing: [] as { currency: string; firstDay: string }[],
}));

vi.mock('../hooks/useInvestments', () => ({
  useInvestments: () => ({ accounts: hookMock.accounts }),
}));
vi.mock('../hooks/useMetals', () => ({
  useMetals: () => ({ summary: { lots: hookMock.lots, missing: hookMock.lotsMissing } }),
}));

const holding = (overrides: Partial<InvestmentHolding>): InvestmentHolding =>
  ({
    id: 'h1',
    symbol: 'ACME',
    name: 'ACME Corp',
    price: 10,
    pricedAt: '2026-11-30T06:00:00Z',
    value: 0,
    ...overrides,
  }) as InvestmentHolding;

const account = (holdings: InvestmentHolding[]): InvestmentAccount =>
  ({ id: 'acc-1', name: 'Broker', holdings, missing: [] }) as unknown as InvestmentAccount;

const lot = (overrides: Partial<MetalLot>): MetalLot =>
  ({ id: 'l1', name: 'Example Coin', value: 100, ...overrides }) as MetalLot;

describe('NoRateNote', () => {
  it('names the holdings and lots with no exchange rate, left out of the totals (#1218)', () => {
    hookMock.accounts = [
      account([holding({ noRate: true }), holding({ id: 'h2', name: 'Example Fund', value: 50 })]),
    ];
    hookMock.lots = [lot({ id: 'l2', name: 'Sample Bar', value: 0, noRate: true })];
    render(<NoRateNote />);

    expect(screen.getByRole('alert').textContent).toMatch(
      /^No exchange rate, left out of the totals: ACME Corp, Sample Bar /,
    );
    expect(screen.getByRole('link', { name: 'Set a rate' })).toHaveAttribute(
      'href',
      '/settings/profile?tab=data&section=exchange-rates',
    );
  });

  it('says nothing while every holding and lot has a rate', () => {
    hookMock.accounts = [account([holding({ noRate: false })])];
    hookMock.lots = [lot({})];
    const { container } = render(<NoRateNote />);

    expect(container).toBeEmptyDOMElement();
  });

  it('prefills the earliest day an account or a lot lacks a rate', () => {
    hookMock.accounts = [
      {
        ...account([holding({ noRate: true })]),
        missing: [{ currency: 'XTS', firstDay: '2026-03-09' }],
      },
    ];
    hookMock.lots = [lot({ noRate: true })];
    hookMock.lotsMissing = [{ currency: 'XTT', firstDay: '2026-03-04' }];
    render(<NoRateNote />);

    expect(screen.getByRole('link')).toHaveAttribute('href', '/settings/profile?tab=data&section=exchange-rates&day=2026-03-04');
  });
});
