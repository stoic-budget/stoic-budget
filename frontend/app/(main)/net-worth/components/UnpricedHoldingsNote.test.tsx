import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { InvestmentAccount, InvestmentHolding } from '../hooks/useInvestments';
import { UnpricedHoldingsNote } from './UnpricedHoldingsNote';

const hookMock = vi.hoisted(() => ({ accounts: [] as InvestmentAccount[] }));

vi.mock('../hooks/useInvestments', () => ({
  useInvestments: () => ({ accounts: hookMock.accounts }),
}));

function holding(overrides: Partial<InvestmentHolding>): InvestmentHolding {
  return {
    id: 'h1',
    symbol: 'ACME',
    name: 'ACME Corp',
    assetClass: 'stock',
    quantity: 10,
    price: 0,
    priceCurrency: 'USD',
    priceSource: 'manual',
    pricedAt: null,
    value: 0,
    hasTrades: false,
    priceHealth: null,
    sector: null,
    region: null,
    country: null,
    lookThrough: null,
    ...overrides,
  };
}

function account(holdings: InvestmentHolding[]): InvestmentAccount {
  return {
    id: 'acc-1',
    name: 'Broker',
    kind: 'investment',
    currency: 'EUR',
    value: 0,
    contributed: 0,
    withdrawn: 0,
    income: 0,
    netInvested: 0,
    gain: 0,
    missing: [],
    holdings,
  };
}

describe('UnpricedHoldingsNote', () => {
  it('names the holdings that have no price and so count as nothing (#696)', () => {
    hookMock.accounts = [
      account([
        holding({}),
        holding({ id: 'h2', symbol: 'ACMB', name: 'Example Fund', pricedAt: '2026-11-30T06:00:00Z', price: 5 }),
        holding({ id: 'h3', symbol: null, name: 'Cash pot' }),
        // Imported cash keeps price 1 and no quote date, and it is counted.
        holding({ id: 'h4', symbol: 'USD', name: 'Cash USD', assetClass: 'cash', price: 1, quantity: 500, value: 500 }),
      ]),
    ];
    render(<UnpricedHoldingsNote />);

    expect(screen.getByRole('alert').textContent).toBe(
      'No price, left out of the totals: ACME Corp',
    );
  });

  it('says nothing while every holding has a price', () => {
    hookMock.accounts = [account([holding({ pricedAt: '2026-11-30T06:00:00Z', price: 5 })])];
    const { container } = render(<UnpricedHoldingsNote />);

    expect(container).toBeEmptyDOMElement();
  });
});
