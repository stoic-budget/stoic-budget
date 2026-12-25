import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { tokenColor } from '@/app/test/theme-tokens';
import type { CryptoHolding } from '../hooks/useCrypto';
import { HoldingsTable } from './HoldingsTable';

const openCoinCard = vi.hoisted(() => vi.fn());
vi.mock('../hooks/coin-card-store', () => ({ openCoinCard }));

const labels = {
  title: 'Holdings',
  empty: 'Coins with a known price appear here',
  asset: 'Asset',
  balance: 'Balance',
  price: 'Price',
  worth: 'Value',
  avgCost: 'Avg cost',
  unrealized: 'Profit',
  basisUnknown: 'No purchase on record',
  share: 'Share',
  addHolding: 'Add holding',
};

function holding(overrides: Partial<CryptoHolding> = {}): CryptoHolding {
  return {
    asset: 'ETH',
    amount: '2',
    price: 2000,
    value: 4000,
    avgCost: 1000,
    cost: 2000,
    unrealized: 2000,
    unrealizedPercent: 100,
    realized: 0,
    basisIncomplete: false,
    ...overrides,
  };
}

const money = (value: number): string => `€${value}`;

describe('HoldingsTable', () => {
  const table = (rows: CryptoHolding[]) =>
    render(
      <HoldingsTable
        holdings={rows}
        labels={labels}
        locale="en"
        currency="USD"
        money={money}
        onAddHolding={() => undefined}
      />,
    );

  it('opens the coin card on a click anywhere in the row', () => {
    openCoinCard.mockClear();
    table([holding({ asset: 'ETH' }), holding({ asset: 'BTC', value: 9000 })]);

    fireEvent.click(screen.getByText('€9000'));
    expect(openCoinCard).toHaveBeenCalledWith('BTC');
  });

  it('opens the coin card from the keyboard: Tab to the ticker, Enter', async () => {
    openCoinCard.mockClear();
    const user = userEvent.setup();
    table([holding({ asset: 'ETH' })]);

    const name = screen.getByRole('button', { name: 'Open the ETH card' });
    name.focus();
    await user.keyboard('{Enter}');
    expect(openCoinCard).toHaveBeenCalledWith('ETH');
  });

  it('gives a sub-cent price its significant digits, not $0.00 (#1714)', () => {
    render(
      <HoldingsTable
        holdings={[holding({ asset: 'SHIB', price: 0.0000032, avgCost: 0.0000021 })]}
        labels={labels}
        locale="en"
        currency="USD"
        money={money}
        onAddHolding={() => undefined}
      />,
    );

    expect(screen.getByText('$0.0000032')).toBeInTheDocument();
    expect(screen.getByText('$0.0000021')).toBeInTheDocument();
  });

  it('asks for the logo by the coin id, never by a ticker alone', () => {
    const { container } = render(
      <HoldingsTable
        holdings={[holding({ asset: 'TON', coinId: 'renamed-coin-one' })]}
        labels={labels}
        locale="en"
        currency="USD"
        money={money}
        onAddHolding={() => undefined}
      />,
    );

    expect(container.querySelector('img')?.getAttribute('src')).toMatch(
      /\/crypto\/icon\/TON\?id=renamed-coin-one$/,
    );
  });

  it('shows what a coin cost on average and what it has gained', () => {
    render(
      <HoldingsTable holdings={[holding()]} labels={labels} locale="en" currency="USD" money={money} onAddHolding={() => undefined} />,
    );

    expect(screen.getByText('€1000')).toBeInTheDocument();
    // Profit is shown as money and as a share of what the coins cost.
    expect(screen.getByText('+€2000')).toBeInTheDocument();
    expect(screen.getByText('+100%')).toBeInTheDocument();
  });

  it('says so instead of showing a gain measured from zero', () => {
    render(
      <HoldingsTable
        holdings={[holding({ avgCost: null, cost: null, unrealized: null, unrealizedPercent: null })]}
        labels={labels}
        locale="en"
        currency="USD"
        money={money}
        onAddHolding={() => undefined}
      />,
    );

    expect(screen.getByText('No purchase on record')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('says from when a stand-in price is, and nothing for today\'s (#696)', () => {
    render(
      <HoldingsTable
        holdings={[holding({ priceAsOf: '2026-11-21' }), holding({ asset: 'BTC' })]}
        labels={labels}
        locale="en"
        currency="USD"
        money={money}
        onAddHolding={() => undefined}
      />,
    );

    expect(screen.getAllByTestId('crypto-price-from')).toHaveLength(1);
    expect(screen.getByText('Price from Nov 21, 2026')).toBeInTheDocument();
  });

  it('marks a loss apart from a gain', () => {
    render(
      <HoldingsTable
        holdings={[holding({ unrealized: -500, unrealizedPercent: -25 })]}
        labels={labels}
        locale="en"
        currency="USD"
        money={money}
        onAddHolding={() => undefined}
      />,
    );

    expect(screen.getByText('-25%')).toBeInTheDocument();
  });

  it('reads a stablecoin to four decimals, so a tiny loss is not a mystery', () => {
    render(
      <HoldingsTable
        holdings={[
          holding({ asset: 'USDT', amount: '1000', price: 0.9991, avgCost: 1, value: 999.1 }),
        ]}
        labels={labels}
        locale="en"
        currency="USD"
        money={money}
        onAddHolding={() => undefined}
      />,
    );

    expect(screen.getByText('$0.9991')).toBeInTheDocument();
    expect(screen.getByText('$1.0000')).toBeInTheDocument();
  });

  it('gives each holding its share of the portfolio and leaves noise uncoloured', () => {
    render(
      <HoldingsTable
        holdings={[
          holding({ asset: 'USDT', value: 75, unrealized: -0.1, unrealizedPercent: -0.07 }),
          holding({ asset: 'ETH', value: 25 }),
        ]}
        labels={labels}
        locale="en"
        currency="USD"
        money={money}
        onAddHolding={() => undefined}
      />,
    );

    expect(screen.getByText('75%')).toBeInTheDocument();
    expect(screen.getByText('25%')).toBeInTheDocument();
    // −0.07% is noise: the figure keeps the text colour.
    expect(screen.getByText('€-0.1')).not.toHaveStyle({ color: tokenColor('--money-down') });
  });

  it('gives no shares while one holding has no value: the rest are not the whole', () => {
    render(
      <HoldingsTable
        holdings={[holding({ asset: 'ETH', value: 25 }), holding({ asset: 'XTS', value: null })]}
        labels={labels}
        locale="en"
        currency="USD"
        money={money}
        onAddHolding={() => undefined}
      />,
    );

    expect(screen.queryByText('100%')).not.toBeInTheDocument();
  });

  it('keeps its title and button with no coins, and one line instead of the table', () => {
    const onAddHolding = vi.fn();
    render(
      <HoldingsTable
        holdings={[]}
        labels={labels}
        locale="en"
        currency="USD"
        money={money}
        onAddHolding={onAddHolding}
      />,
    );

    expect(screen.getByText(labels.title)).toBeInTheDocument();
    expect(screen.getByText(labels.empty)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: labels.addHolding }));
    expect(onAddHolding).toHaveBeenCalledOnce();
  });
});
