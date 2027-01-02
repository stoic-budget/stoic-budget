import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cryptoHolding } from '@/app/test/fixtures/contracts';
import type { CryptoCoinDetail } from '../hooks/useCoinCard';
import { CoinCardSummary } from './CoinCardSummary';
import { CoinPriceChart, tradeMarks } from './CoinPriceChart';

const canEdit = vi.hoisted(() => ({ value: true }));
vi.mock('@/app/hooks/useWorkspacePermission', () => ({
  useWorkspacePermission: (permission: string) => permission === 'wallet.edit' && canEdit.value,
}));

/** What the chart is handed: the markers are how a buy and a sale differ besides colour. */
const drawn = vi.hoisted(() => ({ markers: [] as Array<{ date: string; hollow?: boolean }> }));
vi.mock('@/app/components/charts/lazy-charts', async importOriginal => ({
  ...(await importOriginal<object>()),
  LazyNetWorthArea: (props: { markers?: Array<{ date: string; hollow?: boolean }> }) => {
    drawn.markers = props.markers ?? [];
    return <svg data-testid="drawn-chart" />;
  },
}));

const money = (value: number): string => `€${value}`;
const DAY = '2026-06-01';
const REFUSED = 'Some days are not loaded yet: CoinGecko did not answer this time. Open the card again later.';

function detail(overrides: Partial<CryptoCoinDetail> = {}): CryptoCoinDetail {
  return {
    asset: 'ZZQ',
    coinId: 'zzq-coin-one',
    name: 'Zzq One',
    currency: 'EUR',
    amount: '3',
    holding: cryptoHolding({ asset: 'ZZQ', amount: '3', value: 30 }),
    needsCoin: false,
    places: [],
    history: { status: 'ready', points: [] },
    trades: [],
    olderTrades: false,
    ...overrides,
  };
}

const ready = (prices: Array<number | null>): CryptoCoinDetail['history'] => ({
  status: 'ready',
  points: prices.map((price, index) => ({ date: `2026-06-0${index + 1}`, price })),
});

describe('the coin card', () => {
  beforeEach(() => {
    canEdit.value = true;
  });

  it('shows a coin without purchases with no average price and no gain', () => {
    const received = cryptoHolding({
      asset: 'ZZQ',
      amount: '3',
      value: 30,
      avgCost: null,
      cost: null,
      unrealized: null,
      unrealizedPercent: null,
    });
    render(
      <>
        <CoinCardSummary
          detail={detail({ holding: received })}
          locale="en"
          money={money}
          formatPrice={money}
          onChooseCoin={vi.fn()}
        />
        <CoinPriceChart
          asset="ZZQ"
          history={ready([10, 11, 12])}
          trades={[{ date: DAY, direction: 'in', amount: 3 }]}
          avgCost={null}
          hasOlderTrades={false}
          rateMissing={false}
          locale="en"
          formatPrice={money}
          formatTick={money}
        />
      </>,
    );

    expect(screen.getByText('€30')).toBeInTheDocument();
    expect(screen.getByText('No purchase on record')).toBeInTheDocument();
    expect(screen.queryByText(/^\+/)).toBeNull();
    expect(screen.queryByTestId('coin-average-line')).toBeNull();
  });

  it.each([
    ['part of the balance has no purchase', { avgCost: 8, cost: null, unrealized: null }, true],
    ['no purchase at all: the average says so', { avgCost: null, cost: null, unrealized: null }, false],
    ['every coin has a purchase', { avgCost: 8, cost: 24, unrealized: 6 }, false],
  ])('says why there is no profit when %s', (_case, basis, shown) => {
    render(
      <CoinCardSummary
        detail={detail({
          holding: cryptoHolding({ asset: 'ZZQ', amount: '3', value: 30, ...basis }),
        })}
        locale="en"
        money={money}
        formatPrice={money}
        onChooseCoin={vi.fn()}
      />,
    );

    const line = screen.queryByTestId('coin-profit-unknown');
    if (shown) {
      expect(line).toHaveTextContent('Profit is unknown: some of these coins have no known purchase price.');
    } else {
      expect(line).toBeNull();
    }
  });

  it.each([
    ['the coins and their worth', { amount: '0.12', value: 310 }, 'Earned over the year: 0.12 ZZQ · €310'],
    [
      'the coins and that the money is incomplete',
      { amount: '0.12', value: null },
      'Earned over the year: 0.12 ZZQ · the value is incomplete: some rewards have no price or exchange rate',
    ],
    ['no line without rewards', undefined, null],
  ])('shows what the coin earned: %s', (_case, earned, text) => {
    render(
      <CoinCardSummary
        detail={detail(earned ? { earned } : {})}
        locale="en"
        money={money}
        formatPrice={money}
        onChooseCoin={vi.fn()}
      />,
    );

    const line = screen.queryByTestId('coin-earned');
    if (text) {
      expect(line).toHaveTextContent(text);
    } else {
      expect(line).toBeNull();
    }
  });

  it('names the average price under the chart when there is one', () => {
    render(
      <CoinPriceChart
        asset="ZZQ"
        history={ready([10, 11, 12])}
        trades={[]}
        avgCost={8}
        hasOlderTrades
        rateMissing={false}
        locale="en"
        formatPrice={money}
        formatTick={money}
      />,
    );

    expect(screen.getByTestId('coin-average-line')).toHaveTextContent('€8');
    expect(screen.getByText(/older than a year are not on the chart/)).toBeInTheDocument();
  });

  it('says plainly that the history is not there when CoinGecko refused it, with no empty chart', () => {
    render(
      <CoinPriceChart
        asset="ZZQ"
        history={{ status: 'unavailable', points: [] }}
        trades={[]}
        avgCost={8}
        hasOlderTrades={false}
        rateMissing={false}
        locale="en"
        formatPrice={money}
        formatTick={money}
      />,
    );

    expect(screen.getByTestId('coin-no-history')).toHaveTextContent(/not available yet/);
    expect(screen.queryByTestId('coin-price-chart')).toBeNull();
  });

  it('blames no one when CoinGecko answered and only the rates are missing', () => {
    const { container } = render(
      <CoinPriceChart
        asset="ZZQ"
        history={ready([null, null, 12])}
        trades={[]}
        avgCost={8}
        hasOlderTrades={false}
        rateMissing
        locale="en"
        formatPrice={money}
        formatTick={money}
      />,
    );

    expect(screen.queryByTestId('coin-no-history')).toBeNull();
    expect(container).toBeEmptyDOMElement();
  });

  it('tells a coin to choose from one waiting for its price, and offers the picker', () => {
    const onChooseCoin = vi.fn();
    const { rerender } = render(
      <CoinCardSummary
        detail={detail({ holding: null, needsCoin: true, coinId: null, name: null })}
        locale="en"
        money={money}
        formatPrice={money}
        onChooseCoin={onChooseCoin}
      />,
    );

    expect(screen.getByTestId('coin-no-price')).toHaveTextContent(/not chosen yet/);
    fireEvent.click(screen.getByRole('button', { name: 'Choose coin' }));
    expect(onChooseCoin).toHaveBeenCalled();

    rerender(
      <CoinCardSummary
        detail={detail({ holding: null })}
        locale="en"
        money={money}
        formatPrice={money}
        onChooseCoin={onChooseCoin}
      />,
    );
    expect(screen.getByTestId('coin-no-price')).toHaveTextContent(/No price yet/);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says the card is incomplete while imported rows wait, and why', () => {
    render(
      <CoinCardSummary
        detail={detail({ waiting: { coin: 0, price: 2, rate: 1 } })}
        locale="en"
        money={money}
        formatPrice={money}
        onChooseCoin={vi.fn()}
      />,
    );

    const note = screen.getByTestId('coin-incomplete');
    expect(note).toHaveTextContent('waiting for a price: 2');
    expect(note).toHaveTextContent('waiting for an exchange rate: 1');
    expect(note).not.toHaveTextContent('coin to be chosen');
  });

  it('puts one mark per day and kind on the line', () => {
    expect(
      tradeMarks([
        { date: DAY, direction: 'in', amount: 1 },
        { date: DAY, direction: 'in', amount: 2 },
        { date: DAY, direction: 'out', amount: 0.5 },
      ]),
    ).toEqual([
      { date: DAY, direction: 'in', amount: 3 },
      { date: DAY, direction: 'out', amount: 0.5 },
    ]);
  });

  it('draws a sale as a ring and a purchase as a dot, and names both', () => {
    render(
      <CoinPriceChart
        asset="ZZQ"
        history={ready([10, 11, 12])}
        trades={[
          { date: '2026-06-01', direction: 'in', amount: 2 },
          { date: '2026-06-02', direction: 'out', amount: 1 },
        ]}
        avgCost={null}
        hasOlderTrades={false}
        rateMissing={false}
        locale="en"
        formatPrice={money}
        formatTick={money}
      />,
    );

    expect(drawn.markers.map(marker => [marker.date, Boolean(marker.hollow)])).toEqual([
      ['2026-06-01', false],
      ['2026-06-02', true],
    ]);
    expect(screen.getByText('Bought or received')).toBeInTheDocument();
    expect(screen.getByText('Sold or spent')).toBeInTheDocument();
  });

  it('still draws the stored year when the last days could not be fetched now', () => {
    render(
      <CoinPriceChart
        asset="ZZQ"
        history={{ status: 'unavailable', points: ready([10, 11, null, null]).points }}
        trades={[{ date: '2026-06-03', direction: 'in', amount: 1 }]}
        avgCost={null}
        hasOlderTrades={false}
        rateMissing={false}
        locale="en"
        formatPrice={money}
        formatTick={money}
      />,
    );

    expect(screen.getByTestId('coin-price-chart')).toBeInTheDocument();
    expect(screen.queryByTestId('coin-no-history')).toBeNull();
    expect(screen.getByTestId('coin-days-missing')).toHaveTextContent(REFUSED);
    // The purchase fell on the missing day: no mark, so the legend does not name one.
    expect(drawn.markers).toEqual([]);
    expect(screen.queryByText('Bought or received')).toBeNull();
  });

  // Every 'unavailable' means CoinGecko was asked for a missing day and did not answer:
  // whichever days are missing, the card says so.
  it.each([
    ['only the last days are stored, as on a first open', [null, null, 12, 13]],
    ['an older day is missing', [10, null, 12, 13]],
  ])('says CoinGecko did not answer when %s', (_case, prices) => {
    render(
      <CoinPriceChart
        asset="ZZQ"
        history={{ status: 'unavailable', points: ready(prices).points }}
        trades={[]}
        avgCost={null}
        hasOlderTrades={false}
        rateMissing={false}
        locale="en"
        formatPrice={money}
        formatTick={money}
      />,
    );

    expect(screen.getByTestId('coin-price-chart')).toBeInTheDocument();
    expect(screen.getByTestId('coin-days-missing')).toHaveTextContent(REFUSED);
  });

  it('still names the refusal when a rate is missing too: two causes, two notes', () => {
    render(
      <CoinPriceChart
        asset="ZZQ"
        history={{ status: 'unavailable', points: ready([10, 11, null, null]).points }}
        trades={[]}
        avgCost={null}
        hasOlderTrades={false}
        rateMissing
        locale="en"
        formatPrice={money}
        formatTick={money}
      />,
    );

    expect(screen.getByTestId('coin-days-missing')).toHaveTextContent(REFUSED);
  });

  it('says nothing about CoinGecko when it answered', () => {
    render(
      <CoinPriceChart
        asset="ZZQ"
        history={ready([10, null, 12, 13])}
        trades={[]}
        avgCost={null}
        hasOlderTrades={false}
        rateMissing={false}
        locale="en"
        formatPrice={money}
        formatTick={money}
      />,
    );

    expect(screen.queryByTestId('coin-days-missing')).toBeNull();
  });
});
