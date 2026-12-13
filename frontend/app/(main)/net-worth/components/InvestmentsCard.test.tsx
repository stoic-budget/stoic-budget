import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { InvestmentAccount } from '../hooks/useInvestments';
import { InvestmentsCard } from './InvestmentsCard';

const hookMock = vi.hoisted(() => ({
  accounts: [] as InvestmentAccount[],
  createAccount: vi.fn(async () => undefined),
  deleteAccount: vi.fn(async () => undefined),
  addHolding: vi.fn(async () => undefined),
  updateHolding: vi.fn(async () => undefined),
  deleteHolding: vi.fn(async () => undefined),
  refreshPrices: vi.fn(async () => undefined),
}));

vi.mock('../hooks/useInvestments', async importOriginal => ({
  ...(await importOriginal<typeof import('../hooks/useInvestments')>()),
  useInvestments: () => ({
    accounts: hookMock.accounts,
    isPending: false,
    saving: false,
    createAccount: hookMock.createAccount,
    deleteAccount: hookMock.deleteAccount,
    addHolding: hookMock.addHolding,
    updateHolding: hookMock.updateHolding,
    deleteHolding: hookMock.deleteHolding,
    refreshPrices: hookMock.refreshPrices,
    reload: vi.fn(),
  }),
}));

const pension: InvestmentAccount = {
  id: 'acc-1',
  name: 'Pension',
  kind: 'retirement',
  currency: 'USD',
  value: 1205,
  contributed: 1000,
  withdrawn: 0,
  income: 0,
  netInvested: 1000,
  gain: 205,
  missing: [],
  holdings: [
    {
      id: 'h1',
      symbol: 'VWCE.DE',
      name: 'World ETF',
      assetClass: 'etf',
      quantity: 10,
      price: 120.5,
      priceCurrency: 'EUR',
      priceSource: 'auto',
      pricedAt: '2026-10-01T00:00:00Z',
      value: 1205,
      hasTrades: false,
      priceHealth: { status: 'ok', lastCloseOn: '2026-09-30', failures: 0 },
      sector: null,
      region: null,
      country: null,
      lookThrough: null,
    },
  ],
};

describe('InvestmentsCard', () => {
  beforeEach(() => {
    hookMock.accounts = [];
    hookMock.createAccount.mockClear();
    hookMock.addHolding.mockClear();
    hookMock.refreshPrices.mockClear();
    hookMock.deleteAccount.mockClear();
    hookMock.deleteHolding.mockClear();
    hookMock.updateHolding.mockClear();
  });

  const editHolding = (overrides: Partial<InvestmentAccount['holdings'][number]> = {}) => {
    hookMock.accounts = [{ ...pension, holdings: [{ ...pension.holdings[0], ...overrides }] }];
    render(<InvestmentsCard currency="USD" locale="en" />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit World ETF' }));
    return within(screen.getByRole('dialog'));
  };

  // Deleting and adding it again was the only way, and it lost the trades (#1373).
  it('corrects a holding in place, sending only what changed', () => {
    const dialog = editHolding({ symbol: null });

    expect(dialog.getByLabelText('Price (EUR)')).toHaveValue('120.5');
    fireEvent.change(dialog.getByLabelText('Price (EUR)'), { target: { value: '60' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));

    expect(hookMock.updateHolding).toHaveBeenCalledWith('h1', { price: 60 });
  });

  it('sets a ticker and leaves the price to the quote source from then on', () => {
    const dialog = editHolding({ symbol: null });

    fireEvent.change(dialog.getByLabelText('Ticker'), { target: { value: 'ACMX' } });
    fireEvent.change(dialog.getByLabelText('Quantity'), { target: { value: '12' } });
    expect(dialog.getByLabelText('Price (EUR)')).toBeDisabled();
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));

    expect(hookMock.updateHolding).toHaveBeenCalledWith('h1', { symbol: 'ACMX', quantity: 12 });
  });

  it('does not take a typed price for a holding with a ticker: the next refresh would undo it', () => {
    const dialog = editHolding();

    expect(dialog.getByLabelText('Price (EUR)')).toBeDisabled();
    expect(dialog.getByText('With a ticker, the price comes from the quote source.')).toBeInTheDocument();
  });

  it('leaves the quantity to the trades when the holding has them', () => {
    const dialog = editHolding({ symbol: null, hasTrades: true });

    expect(dialog.getByLabelText('Quantity')).toBeDisabled();
    fireEvent.change(dialog.getByLabelText('Price (EUR)'), { target: { value: '130' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));

    expect(hookMock.updateHolding).toHaveBeenCalledWith('h1', { price: 130 });
  });

  it('edits a holding of quantity 0, as the server takes it', () => {
    const dialog = editHolding({ symbol: null, quantity: 0 });

    fireEvent.change(dialog.getByLabelText('Price (EUR)'), { target: { value: '60' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));

    expect(hookMock.updateHolding).toHaveBeenCalledWith('h1', { price: 60 });
  });

  it.each([
    ['a ticker over 32 characters', 'Ticker', 'A'.repeat(33)],
    ['a quantity it cannot read', 'Quantity', 'abc'],
    ['an empty price', 'Price (EUR)', ''],
  ])('saves nothing with %s', (_case, label, value) => {
    const dialog = editHolding({ symbol: null });

    // Another field changed, so only the one under test can keep Save off.
    fireEvent.change(dialog.getByLabelText('Quantity'), { target: { value: '11' } });
    fireEvent.change(dialog.getByLabelText('Price (EUR)'), { target: { value: '60' } });
    fireEvent.change(dialog.getByLabelText(label), { target: { value } });

    expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  // A holding goes with its trades, an account with its holdings: one stray tap must not do it (#1374).
  it.each([
    ['a holding', 'World ETF', () => hookMock.deleteHolding, 'h1'],
    ['an account', 'Pension', () => hookMock.deleteAccount, 'acc-1'],
  ])('asks before it deletes %s', (_kind, name, remove, id) => {
    hookMock.accounts = [pension];
    render(<InvestmentsCard currency="USD" locale="en" />);

    fireEvent.click(screen.getByRole('button', { name: `Delete ${name}` }));
    expect(remove()).not.toHaveBeenCalled();
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText(`Delete “${name}”?`)).toBeInTheDocument();

    fireEvent.click(dialog.getByRole('button', { name: 'Delete' }));
    expect(remove()).toHaveBeenCalledWith(id);
  });

  it('names the currencies behind its dashes, with the way to set a rate', () => {
    hookMock.accounts = [
      {
        ...pension,
        value: null,
        contributed: null,
        missing: [{ currency: 'XTS', firstDay: '2026-03-04' }],
        holdings: [{ ...pension.holdings[0], noRate: true, priceCurrency: 'XXX' }],
      },
    ];
    render(<InvestmentsCard currency="USD" locale="en" />);

    expect(screen.getByRole('status')).toHaveTextContent(/XXX, XTS/);
    expect(screen.getByRole('link', { name: /Set a rate/ })).toHaveAttribute('href', '/settings/profile?tab=data&section=exchange-rates&day=2026-03-04');
  });

  it('creates an account from a dialog, not a form on the page', () => {
    render(<InvestmentsCard currency="USD" locale="en" />);

    expect(screen.getByText('No investment or retirement accounts yet')).toBeInTheDocument();
    expect(screen.queryByLabelText('Account name')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add account' }));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.change(dialog.getByLabelText('Account name'), { target: { value: 'Broker' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Add account' }));
    expect(hookMock.createAccount).toHaveBeenCalledWith('Broker', 'investment');
  });

  it('lists holdings with value, contributed and gain, and offers a price refresh', () => {
    hookMock.accounts = [pension];
    render(<InvestmentsCard currency="USD" locale="en" />);

    expect(screen.getByText('World ETF')).toBeInTheDocument();
    // The amount is an element of its own (privacy mode); the line is around it.
    expect(screen.getByText(/Gain:/).textContent).toMatch(/Gain: \+/);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh prices' }));
    expect(hookMock.refreshPrices).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByLabelText('Ticker'), { target: { value: 'aapl' } });
    fireEvent.change(screen.getByLabelText('Quantity'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add holding' }));
    expect(hookMock.addHolding).toHaveBeenCalledWith(
      'acc-1',
      expect.objectContaining({ symbol: 'aapl', quantity: 3, priceCurrency: 'USD' }),
    );
  });

  const addWithPrice = (price: string) => {
    hookMock.accounts = [pension];
    render(<InvestmentsCard currency="USD" locale="en" />);
    fireEvent.change(screen.getByLabelText('Ticker'), { target: { value: 'ACMX' } });
    fireEvent.change(screen.getByLabelText('Quantity'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('Price (USD)'), { target: { value: price } });
    fireEvent.click(screen.getByRole('button', { name: 'Add holding' }));
  };

  it.each([
    ['152,30', 152.3],
    ['1.234', 1.234],
    ['0.125', 0.125],
    ['', undefined],
  ])('adds a holding priced "%s" at %s', (typed, price) => {
    addWithPrice(typed);

    expect(hookMock.addHolding).toHaveBeenCalledWith('acc-1', expect.objectContaining({ price }));
  });

  it.each(['1,234.5', '1,500', 'about 10', '-5'])('adds nothing at a price it cannot read: "%s"', price => {
    addWithPrice(price);

    expect(hookMock.addHolding).not.toHaveBeenCalled();
  });

  it('says since when the price feed has stopped for a holding', () => {
    const [holding] = pension.holdings;
    hookMock.accounts = [
      {
        ...pension,
        holdings: [
          { ...holding, priceHealth: { status: 'stale', lastCloseOn: '2026-09-30', failures: 6 } },
        ],
      },
    ];
    render(<InvestmentsCard currency="USD" locale="en" />);

    expect(screen.getByTestId('price-feed-stale')).toHaveTextContent('no quotes since Sep 30, 2026');
  });

  it('shows a ticker the source never priced as having no price, not as worth 0 (#696)', () => {
    const [holding] = pension.holdings;
    hookMock.accounts = [
      {
        ...pension,
        value: 0,
        holdings: [
          {
            ...holding,
            symbol: 'ACME',
            name: 'ACME',
            price: 0,
            priceSource: 'manual',
            pricedAt: null,
            value: 0,
            priceHealth: null,
          },
        ],
      },
    ];
    render(<InvestmentsCard currency="USD" locale="en" />);

    const row = screen.getByTestId('holding-no-price').closest('tr') as HTMLElement;
    expect(within(row).getByText('No price')).toBeInTheDocument();
    expect(within(row).queryByText('$0.00')).toBeNull();
    expect(within(row).getByText('—')).toBeInTheDocument();
  });

  it('prints a dash for what was paid in while a contribution has no exchange rate', () => {
    hookMock.accounts = [{ ...pension, contributed: null, gain: null }];
    render(<InvestmentsCard currency="USD" locale="en" />);

    const line = screen.getByText(/Contributed:/);
    expect(line).toHaveTextContent('Contributed: —');
    expect(line).not.toHaveTextContent('$0');
  });
});
