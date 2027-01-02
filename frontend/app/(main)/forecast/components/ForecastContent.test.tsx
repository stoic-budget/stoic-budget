import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { tokenColor } from '@/app/test/theme-tokens';
import type { ForecastData } from '../hooks/useForecast';
import { ForecastContent } from './ForecastContent';

vi.mock('@/app/contexts/CurrencyDisplayContext', () => ({
  useCurrencyDisplay: () => ({ showConverted: false, workspaceCurrency: 'EUR' }),
}));

const hookMock = vi.hoisted(() => ({
  state: {} as Record<string, unknown>,
  toggleExcluded: vi.fn(),
  setFactor: vi.fn(),
  setHorizon: vi.fn(),
}));

vi.mock('../hooks/useForecast', async importOriginal => ({
  ...(await importOriginal<typeof import('../hooks/useForecast')>()),
  useForecast: () => hookMock.state,
}));
vi.mock('./ForecastChart', () => ({ ForecastChart: () => <div data-testid="forecast-chart" /> }));
vi.mock('./PaycheckPlanner', () => ({ PaycheckPlanner: () => <div data-testid="paycheck-planner" /> }));
vi.mock('./ForecastAddExpense', () => ({ ForecastAddExpense: () => null }));

const data: ForecastData = {
  currency: 'USD',
  profile: 'home',
  horizonDays: 90,
  openingBalance: 1000,
  closingBalance: 700,
  totalInflow: 2000,
  totalOutflow: 1800,
  totalEveryday: 500,
  totalIrregularIncome: 0,
  days: [
    { date: '2026-10-01', inflow: 0, outflow: 0, everyday: 5, irregularIncome: 0, balance: 995 },
  ],
  events: [
    { date: '2026-10-05', label: 'Landlord', amount: -500, kind: 'payable', sourceId: 'p1' },
    { date: '2026-10-10', label: 'ACME', amount: 2000, kind: 'income', sourceId: 'income:0' },
  ],
  lowestBalance: 480,
  lowestBalanceDate: '2026-10-09',
  shortfallDate: null,
  safeToSpend: { amount: 480, untilDate: '2026-10-09', nextIncomeDate: '2026-10-10' },
  runwayMonths: null,
  runwayChange: 1200,
  runwayDays: 365,
  everydayMonthly: 300,
  irregularIncomeMonthly: 0,
  monthlyIncome: 2000,
  monthlyExpense: 1700,
  monthsObserved: 3,
  caveats: [],
  unscheduledCommitted: 0,
  recurringIncome: [],
};

const setState = (overrides: Partial<ForecastData> = {}, extra: Record<string, unknown> = {}) => {
  hookMock.state = {
    data: { ...data, ...overrides },
    isPending: false,
    isFetching: false,
    error: null,
    horizon: 90,
    setHorizon: hookMock.setHorizon,
    scenario: { incomeFactor: 1, expenseFactor: 1, exclude: [] },
    toggleExcluded: hookMock.toggleExcluded,
    setFactor: hookMock.setFactor,
    ...extra,
  };
};

describe('ForecastContent', () => {
  beforeEach(() => {
    hookMock.toggleExcluded.mockReset();
    hookMock.setFactor.mockReset();
  });

  it('shows safe-to-spend until payday at home and lists what is ahead with a checkbox each', () => {
    setState();
    render(<ForecastContent />);

    expect(screen.getByText('Safe to spend')).toBeInTheDocument();
    expect(screen.getByText(/until payday/)).toBeInTheDocument();
    expect(screen.getByText('None expected in this horizon')).toBeInTheDocument();
    expect(screen.getByText('Landlord')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Landlord' }));
    expect(hookMock.toggleExcluded).toHaveBeenCalledWith('p1');
  });

  it('names the currencies without a rate and shows no figures (#787)', () => {
    setState({ missingRates: ['XTS'], closingBalance: null, lowestBalance: null, days: [] });
    render(<ForecastContent />);

    expect(screen.getByRole('status')).toHaveTextContent('XTS');
    expect(screen.queryByText('Lowest balance')).toBeNull();
  });

  it('says nothing about rates when every currency has one', () => {
    setState();
    render(<ForecastContent />);

    expect(screen.queryByText(/XTS/)).toBeNull();
  });

  it('lists an item once while the previous curve is still on screen after unticking it', () => {
    setState();
    const { rerender } = render(<ForecastContent />);

    setState({}, { scenario: { incomeFactor: 1, expenseFactor: 1, exclude: ['p1'] } });
    rerender(<ForecastContent />);

    expect(screen.getAllByRole('checkbox', { name: 'Landlord' })).toHaveLength(1);
  });

  // An answer cached before runwayShortfallDate: under a year of runway now always comes with a day.
  it('shows the runway in months from an answer cached before the day below zero was sent', () => {
    setState({ profile: 'business', runwayMonths: 4.5, runwayChange: -800 });
    render(<ForecastContent />);

    expect(screen.getByText('Runway')).toBeInTheDocument();
    expect(screen.getByText('4.5 months at the current burn')).toBeInTheDocument();
    expect(screen.getByText('None expected in this horizon')).toBeInTheDocument();
    expect(screen.queryByText('Safe to spend')).not.toBeInTheDocument();
  });

  it.each([
    ['a year that ends higher', { runwayMonths: null, runwayChange: 2195 }],
    ['months of money at the average pace', { runwayMonths: 18, runwayChange: -600 }],
  ])('leads with the day the balance goes negative, whatever %s says', (_case, year) => {
    setState({ profile: 'business', shortfallDate: '2026-11-20', ...year });
    render(<ForecastContent />);

    const headline = screen.getByText('Balance goes negative on Nov 20');
    expect(headline).toHaveStyle({ color: tokenColor('--money-down') });
    // Said once, and nothing beside it speaks of growth or of months left.
    expect(screen.getAllByText(/goes negative/i)).toHaveLength(1);
    expect(screen.queryByText('Balance is growing')).not.toBeInTheDocument();
    expect(screen.queryByText(/over 365 days/)).not.toBeInTheDocument();
    expect(screen.queryByText(/current burn/)).not.toBeInTheDocument();
  });

  it.each([
    ['a year that ends higher', { runwayMonths: null, runwayChange: 2195 }],
    ['months of money at the average pace', { runwayMonths: 7.5, runwayChange: -4000 }],
  ])('names a day past the horizon with its year, whatever %s says', (_case, year) => {
    setState({ profile: 'business', runwayShortfallDate: '2027-02-01', ...year });
    render(<ForecastContent />);

    expect(screen.getByText('Balance goes negative on Feb 1, 2027')).toHaveStyle({
      color: tokenColor('--money-down'),
    });
    expect(screen.queryByText('Balance is growing')).not.toBeInTheDocument();
    expect(screen.queryByText(/over 365 days/)).not.toBeInTheDocument();
    expect(screen.queryByText(/current burn/)).not.toBeInTheDocument();
    // "None expected in this horizon" beside it would read as a denial.
    expect(screen.queryByText('None expected in this horizon')).not.toBeInTheDocument();
  });

  it('keeps the home page to its own horizon', () => {
    setState({ runwayShortfallDate: '2027-02-01' });
    render(<ForecastContent />);

    expect(screen.queryByText(/goes negative/i)).not.toBeInTheDocument();
    expect(screen.getByText('None expected in this horizon')).toBeInTheDocument();
  });

  it('warns in red when a cached answer gives under three months', () => {
    setState({ profile: 'business', runwayMonths: 2.5, runwayChange: -4000 });
    const { unmount } = render(<ForecastContent />);
    expect(screen.getByText('2.5 months at the current burn')).toHaveStyle({
      color: tokenColor('--money-down'),
    });
    unmount();

    setState({ profile: 'business', runwayMonths: 3, runwayChange: -4000 });
    render(<ForecastContent />);
    expect(screen.getByText('3 months at the current burn')).not.toHaveStyle({
      color: tokenColor('--money-down'),
    });
  });

  it('says a balance that stays above zero is growing, with the change of the year', () => {
    setState({ profile: 'business', runwayMonths: null, runwayChange: 2195 });
    render(<ForecastContent />);

    expect(screen.getByText('Balance is growing')).toBeInTheDocument();
    expect(screen.getByText(/over 365 days/)).toHaveTextContent('+$2,195 over 365 days');
    expect(screen.queryByText('None expected in this horizon')).not.toBeInTheDocument();
  });

  it('keeps the shortfall in its own card at home', () => {
    setState({ shortfallDate: '2026-11-20' });
    render(<ForecastContent />);

    expect(screen.getByText('Safe to spend')).toBeInTheDocument();
    expect(screen.getByText('balance goes negative on Nov 20')).toBeInTheDocument();
  });

  it('shows how long the money lasts if income stopped, at home only', () => {
    setState({ openingBalance: 1200, everydayMonthly: 300 });
    const { unmount } = render(<ForecastContent />);
    expect(screen.getByText('If income stopped')).toBeInTheDocument();
    unmount();

    setState({ profile: 'business', openingBalance: 1200, everydayMonthly: 300 });
    render(<ForecastContent />);
    expect(screen.queryByText('If income stopped')).not.toBeInTheDocument();
  });

  it('rounds the runway to one decimal', () => {
    setState({ profile: 'business', runwayMonths: 18.09, runwayShortfallDate: null });
    render(<ForecastContent />);

    expect(screen.getByText('18.1 months at the current burn')).toBeInTheDocument();
  });

  it('says what the averages hold, income beyond the paydays included', () => {
    setState({ irregularIncomeMonthly: 450 });
    render(<ForecastContent />);

    // Income sits on its own line under the spending one, whole sums without ".00".
    expect(screen.getByText(/a month of everyday spending/)).not.toHaveTextContent(/other income/);
    expect(screen.getByText(/other income beyond regular paydays/)).toHaveTextContent(
      /\$450 a month of other income beyond regular paydays/,
    );
  });

  it('says the forecast is rough and why when what it stands on is thin', () => {
    setState({
      caveats: ['shortHistory', 'noEverydaySpending', 'derivedBalance'],
      monthsObserved: 1,
      openingBalance: 1200,
    });
    render(<ForecastContent />);

    expect(screen.getByRole('note')).toHaveTextContent('A rough estimate');
    expect(screen.getByText(/Only 1 of the last 3 months has data/)).toBeInTheDocument();
    // One month, not "1 months" (#1815).
    expect(screen.getByText(/a month of everyday spending/)).toHaveTextContent(
      /from the last month$/,
    );
    expect(screen.getByText(/not counting subscriptions/)).toHaveTextContent('(last month)');
    expect(screen.getByText(/no everyday spending beyond subscriptions/)).toBeInTheDocument();
    expect(screen.getByText(/not read from an account/)).toBeInTheDocument();
  });

  it('says nothing about reliability when the forecast has no caveats', () => {
    setState();
    render(<ForecastContent />);

    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });

  it('says overdue bills are counted as paid today', () => {
    setState({
      events: [
        {
          date: '2026-10-01',
          label: 'Tax office',
          amount: -4120,
          kind: 'payable',
          sourceId: 'tax',
          isOverdue: true,
        },
      ],
    });
    render(<ForecastContent />);

    expect(screen.getByText(/Overdue bills are assumed paid today/)).toBeInTheDocument();
    expect(screen.getByText('overdue').className).toBe('seneca-forecast-overdue');
  });

  it('fades an item left out of the scenario rather than hiding it', () => {
    setState({}, { scenario: { incomeFactor: 1, expenseFactor: 1, exclude: ['p1'] } });
    render(<ForecastContent />);

    expect(screen.getByText('Landlord').closest('li')).toHaveStyle({ opacity: '0.45' });
  });

  it('offers an empty state when there is nothing to project', () => {
    setState({ events: [], everydayMonthly: 0, openingBalance: 0 });
    render(<ForecastContent />);

    expect(screen.getByText(/Nothing to forecast yet/)).toBeInTheDocument();
  });
});
