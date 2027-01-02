import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReturnsData } from '../hooks/useReturns';
import { PerformanceTab } from './PerformanceTab';

const hook = vi.hoisted(() => ({
  data: undefined as ReturnsData | undefined,
  range: null as string | null,
  isError: false,
}));

vi.mock('../hooks/useReturns', async importOriginal => ({
  ...(await importOriginal<typeof import('../hooks/useReturns')>()),
  useReturns: (range: string) => {
    hook.range = range;
    return { data: hook.data, isPending: !hook.data && !hook.isError, isError: hook.isError };
  },
}));

vi.mock('@/app/components/charts/lazy-charts', () => ({
  LazyReturnsArea: () => <div data-testid="returns-area" />,
}));

function returns(overrides: Partial<ReturnsData> = {}): ReturnsData {
  return {
    range: '1y',
    from: '2025-10-10',
    to: '2026-10-10',
    days: 365,
    currency: 'EUR',
    summary: {
      startValue: 10_000,
      endValue: 12_500,
      contributions: 1_500,
      withdrawals: 0,
      income: 120,
      gain: 1_120,
      netInvested: 11_000,
      returnPercent: 10.4,
      method: 'modified_dietz',
      annualizedPercent: 10.1,
      annualizedMethod: 'xirr',
    },
    series: [],
    sources: [
      {
        kind: 'account',
        id: 'broker',
        name: 'Broker',
        scope: 'period',
        startValue: 10_000,
        endValue: 12_500,
        contributions: 1_500,
        withdrawals: 0,
        income: 120,
        gain: 1_120,
        returnPercent: 10.4,
        includedInReturn: true,
        flags: [],
      },
    ],
    flags: [],
    missing: [],
    ...overrides,
  };
}

describe('PerformanceTab', () => {
  beforeEach(() => {
    hook.data = undefined;
    hook.range = null;
    hook.isError = false;
  });

  it('leads with money in, value now and the gain, and names the method behind the percentage', () => {
    hook.data = returns();

    render(<PerformanceTab range="1y" onRangeChange={vi.fn()} />);

    const kpis = within(screen.getByTestId('returns-kpis'));
    expect(kpis.getByText('€11,000.00')).toBeInTheDocument();
    expect(kpis.getByText('€12,500.00')).toBeInTheDocument();
    expect(kpis.getByText('€1,120.00')).toBeInTheDocument();
    expect(kpis.getByText('+10.4%')).toBeInTheDocument();
    expect(kpis.getByText(/incl\. €120\.00 in dividends and interest/)).toBeInTheDocument();
    expect(
      kpis.getByText('Money-weighted (Modified Dietz) · +10.1% a year (XIRR)'),
    ).toBeInTheDocument();
    expect(kpis.queryByText(/Also held/)).toBeNull();
  });

  // Every headline figure covers the accounts in the return; the others are listed with their value (#1377).
  it('lists an account held but left out of the return with its value, under figures that add up', () => {
    const broker = returns().sources[0];
    hook.data = returns({
      summary: { ...returns().summary, endValue: 1_100, netInvested: 1_000, gain: 100, income: 0 },
      sources: [
        { ...broker, endValue: 1_100 },
        { ...broker, id: 'gift', name: 'Gift', endValue: 300, includedInReturn: false, returnPercent: null, flags: ['no_contributions'] },
      ],
      flags: [{ code: 'no_contributions', sourceId: 'gift' }],
    });

    render(<PerformanceTab range="all" onRangeChange={vi.fn()} />);

    const kpis = within(screen.getByTestId('returns-kpis'));
    expect(kpis.getByText('€1,100.00')).toBeInTheDocument();
    expect(kpis.getByText('€1,000.00')).toBeInTheDocument();
    expect(kpis.getByText('€100.00')).toBeInTheDocument();
    const caption = kpis.getByText('Also held, not in the return: Gift €300.00');
    // Clamped to two lines on a phone; the whole list stays in the tooltip.
    expect(caption).toHaveAttribute('title', 'Also held, not in the return: Gift €300.00');
    expect(screen.getByTestId('returns-area')).toBeInTheDocument();
  });

  it('shows dashes, no curve and why when no account can be measured over the period', () => {
    const broker = returns().sources[0];
    hook.data = returns({
      range: '30d',
      days: 30,
      summary: {
        ...returns().summary,
        startValue: null,
        endValue: null,
        contributions: null,
        withdrawals: null,
        income: null,
        gain: null,
        netInvested: null,
        returnPercent: null,
        annualizedPercent: null,
        annualizedMethod: null,
      },
      series: [],
      sources: [
        { ...broker, id: 'acme', name: 'ACME Broker', startValue: null, endValue: 300, gain: null, includedInReturn: false, returnPercent: null, flags: ['opening_value_unknown'] },
      ],
      flags: [{ code: 'opening_value_unknown', sourceId: 'acme' }],
    });

    render(<PerformanceTab range="30d" onRangeChange={vi.fn()} />);

    const kpis = within(screen.getByTestId('returns-kpis'));
    expect(kpis.getAllByText('—')).toHaveLength(4);
    expect(kpis.queryByText('€0.00')).toBeNull();
    expect(kpis.getByText('No account can be measured over this period')).toBeInTheDocument();
    expect(kpis.getByText('Also held, not in the return: ACME Broker €300.00')).toBeInTheDocument();
    expect(screen.queryByTestId('returns-area')).toBeNull();
    expect(within(screen.getByTestId('returns-chart')).getByText('No account can be measured over this period')).toBeInTheDocument();
  });

  const NO_FIGURES = {
    ...returns().summary,
    startValue: null,
    endValue: null,
    contributions: null,
    withdrawals: null,
    income: null,
    gain: null,
    netInvested: null,
    returnPercent: null,
    annualizedPercent: null,
    annualizedMethod: null,
  };

  // The account is counted, but a rate is missing: the reason is the rate, said in words (#1377).
  it('names the missing rate, not an empty chart, when a rate keeps the headline blank', () => {
    hook.data = returns({
      range: 'all',
      summary: NO_FIGURES,
      series: [],
      sources: [{ ...returns().sources[0], endValue: 1_200 }],
      flags: [{ code: 'missing_fx', detail: 'XTS' }],
    });

    render(<PerformanceTab range="all" onRangeChange={vi.fn()} />);

    const reason = 'No exchange rate for XTS: totals that need it are not shown.';
    expect(screen.queryByTestId('returns-area')).toBeNull();
    expect(within(screen.getByTestId('returns-chart')).getByText(reason)).toBeInTheDocument();
    expect(within(screen.getByTestId('returns-kpis')).getByText(reason)).toBeInTheDocument();
    expect(screen.queryByText('No account can be measured over this period')).toBeNull();
  });

  it('says which rate a left-out account lacks instead of a bare dash', () => {
    const broker = returns().sources[0];
    hook.data = returns({
      summary: NO_FIGURES,
      series: [],
      sources: [
        { ...broker, id: 'japan', name: 'ACME Japan', endValue: null, gain: null, includedInReturn: false, returnPercent: null, flags: ['missing_fx'] },
      ],
      flags: [{ code: 'missing_fx', sourceId: 'japan', detail: 'JPY' }],
    });

    render(<PerformanceTab range="1y" onRangeChange={vi.fn()} />);

    const kpis = within(screen.getByTestId('returns-kpis'));
    expect(kpis.getByText('Also held, not in the return: ACME Japan — no rate for JPY')).toBeInTheDocument();
    expect(kpis.getByText('No exchange rate for JPY: totals that need it are not shown.')).toBeInTheDocument();
    expect(kpis.queryByText('No account can be measured over this period')).toBeNull();
  });

  it('states no annual rate for a window shorter than a year', () => {
    hook.data = returns({
      range: '30d',
      days: 30,
      summary: { ...returns().summary, annualizedPercent: null, annualizedMethod: null },
    });

    render(<PerformanceTab range="30d" onRangeChange={vi.fn()} />);

    expect(screen.getByText('Money-weighted (Modified Dietz)')).toBeInTheDocument();
    expect(screen.queryByText(/a year \(XIRR\)/)).toBeNull();
  });

  it('says what keeps a line out of the figures, by name, before the notes', () => {
    hook.data = returns({
      sources: [
        { ...returns().sources[0] },
        {
          ...returns().sources[0],
          id: 'pension',
          name: 'Pension',
          includedInReturn: false,
          returnPercent: null,
          flags: ['opening_value_unknown'],
        },
        {
          ...returns().sources[0],
          kind: 'crypto',
          id: 'crypto',
          name: 'crypto',
          scope: 'all_time',
          includedInReturn: false,
          returnPercent: null,
          flags: ['crypto_not_in_return'],
        },
      ],
      flags: [
        { code: 'crypto_not_in_return', sourceId: 'crypto' },
        { code: 'opening_value_unknown', sourceId: 'pension' },
      ],
    });

    render(<PerformanceTab range="1y" onRangeChange={vi.fn()} />);

    const alerts = within(screen.getByTestId('returns-flags')).getAllByRole('listitem');
    expect(alerts[0]).toHaveTextContent(/^Pension is not in the return/);
    expect(alerts[1]).toHaveTextContent(/^Crypto is shown over its whole history/);
    expect(screen.getByText('Also held, not in the return: Pension €12,500.00')).toBeInTheDocument();
    // Crypto keeps its own line, apart from the accounts left out.
    expect(screen.getByText('Crypto not included')).toBeInTheDocument();
    const table = within(screen.getByTestId('returns-sources'));
    expect(table.getByText('Crypto')).toBeInTheDocument();
    expect(table.getByText('all time · not in the return')).toBeInTheDocument();
  });

  it('names the currency with no rate and links to the first day it is needed', () => {
    hook.data = returns({
      flags: [{ code: 'missing_fx', detail: 'XTS' }],
      missing: [
        { currency: 'XTS', firstDay: '2026-03-04' },
        { currency: 'XXX', firstDay: '2026-01-01' },
      ],
    });

    render(<PerformanceTab range="1y" onRangeChange={vi.fn()} />);

    const alert = within(screen.getByTestId('returns-flags')).getByRole('listitem');
    expect(alert).toHaveTextContent('No exchange rate for XTS');
    expect(alert).not.toHaveTextContent(/left out/);
    expect(within(alert).getByRole('link', { name: /Set a rate/ })).toHaveAttribute('href', '/settings/profile?tab=data&section=exchange-rates&day=2026-03-04');
  });

  it('says crypto is counted at face value when there is no rate, as a warning', () => {
    hook.data = returns({ flags: [{ code: 'crypto_face_value', detail: 'USD' }] });

    render(<PerformanceTab range="1y" onRangeChange={vi.fn()} />);

    const alert = within(screen.getByTestId('returns-flags')).getByRole('listitem');
    expect(alert).toHaveTextContent(
      'Crypto is counted in USD at face value: there is no exchange rate to your currency.',
    );
    expect(alert).not.toHaveTextContent(/left out/);
    // Not a mere note: the figures are in another currency than their label.
    expect(alert.firstElementChild).toHaveAttribute('data-tone', 'warning');
  });

  it('shows no face-value note when the rate is there', () => {
    hook.data = returns();

    render(<PerformanceTab range="1y" onRangeChange={vi.fn()} />);

    expect(screen.queryByText(/at face value/)).toBeNull();
  });

  /** Lines are listed, none is in the return: the summary is a sum over nothing. */
  const nothingCounted = (source: Partial<ReturnsData['sources'][number]>) =>
    returns({
      summary: {
        ...returns().summary,
        startValue: 0,
        endValue: 0,
        income: 0,
        gain: 0,
        netInvested: 0,
        returnPercent: null,
        annualizedPercent: null,
      },
      sources: [{ ...returns().sources[0], includedInReturn: false, ...source }],
    });

  it('shows no zero cards, chart or period switcher when only crypto is listed', () => {
    hook.data = nothingCounted({ kind: 'crypto', id: 'crypto', scope: 'all_time' });

    render(<PerformanceTab range="1y" onRangeChange={vi.fn()} />);

    expect(screen.queryByTestId('returns-kpis')).toBeNull();
    expect(screen.queryByTestId('returns-chart')).toBeNull();
    expect(screen.queryByRole('tab', { name: '5Y' })).toBeNull();
    expect(screen.getByText(/No return to show yet/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Holdings' })).toHaveAttribute(
      'href',
      '/holdings',
    );
    expect(screen.getByTestId('returns-sources')).toHaveTextContent('Crypto');
  });

  it('shows the empty state, not dashes, when the answer has no figures and only crypto is listed', () => {
    const base = nothingCounted({ kind: 'crypto', id: 'crypto', scope: 'all_time' });
    hook.data = {
      ...base,
      summary: {
        ...base.summary,
        startValue: null,
        endValue: null,
        income: null,
        gain: null,
        netInvested: null,
      },
    };

    render(<PerformanceTab range="1y" onRangeChange={vi.fn()} />);

    expect(screen.queryByTestId('returns-kpis')).toBeNull();
    expect(screen.getByText(/No return to show yet/)).toBeInTheDocument();
  });

  it('keeps the period switcher when an account is left out: another window may count it', () => {
    hook.data = nothingCounted({ flags: ['opening_value_unknown'] });

    render(<PerformanceTab range="1y" onRangeChange={vi.fn()} />);

    expect(screen.queryByTestId('returns-kpis')).toBeNull();
    expect(screen.getByRole('tab', { name: '5Y' })).toBeInTheDocument();
  });

  it('shows no zero cards for an account with nothing in it yet', () => {
    const data = nothingCounted({
      startValue: 0,
      endValue: 0,
      contributions: 0,
      withdrawals: 0,
      income: 0,
      gain: 0,
      returnPercent: null,
    });
    hook.data = { ...data, sources: [{ ...data.sources[0], includedInReturn: true }] };

    render(<PerformanceTab range="1y" onRangeChange={vi.fn()} />);

    expect(screen.queryByTestId('returns-kpis')).toBeNull();
  });

  it('points to the holdings page when there is nothing to measure', () => {
    hook.data = returns({ sources: [] });

    render(<PerformanceTab range="1y" onRangeChange={vi.fn()} />);

    expect(screen.getByRole('link', { name: 'Open Holdings' })).toHaveAttribute(
      'href',
      '/holdings',
    );
  });

  it('marks up or down with a dot, and leaves a zero unmarked', () => {
    hook.data = returns({ summary: { ...returns().summary, gain: 0 } });

    render(<PerformanceTab range="1y" onRangeChange={vi.fn()} />);

    const dots = screen.getByTestId('returns-kpis').querySelectorAll('[class*="stat-dot--"]');
    // Only the percentage is not zero.
    expect(dots).toHaveLength(1);
  });

  it('hides every headline figure in privacy mode, the percentage too', () => {
    hook.data = returns();

    render(<PerformanceTab range="1y" onRangeChange={vi.fn()} />);

    const kpis = within(screen.getByTestId('returns-kpis'));
    for (const figure of ['€11,000.00', '€12,500.00', '€1,120.00', '+10.4%']) {
      expect(kpis.getByText(figure).closest('.seneca-private')).not.toBeNull();
    }
  });

  it('links a note that is fixed on Holdings to that page', () => {
    hook.data = returns({ flags: [{ code: 'no_contributions', sourceId: 'broker' }] });

    render(<PerformanceTab range="1y" onRangeChange={vi.fn()} />);

    const note = within(screen.getByTestId('returns-flags'));
    expect(note.getByRole('link', { name: 'Open Holdings' })).toHaveAttribute('href', '/holdings');
  });

  it('says the returns could not be loaded', () => {
    hook.isError = true;

    render(<PerformanceTab range="1y" onRangeChange={vi.fn()} />);

    expect(screen.getByRole('alert')).toHaveTextContent('Could not load the returns');
  });

  it('switches the window', () => {
    hook.data = returns();
    const onRangeChange = vi.fn();

    render(<PerformanceTab range="1y" onRangeChange={onRangeChange} />);
    fireEvent.click(screen.getByRole('tab', { name: '5Y' }));

    expect(hook.range).toBe('1y');
    expect(onRangeChange).toHaveBeenCalledWith('5y');
  });

  /** A flow of the account has no rate: nothing summed from the flows is known. */
  const unrated = () =>
    returns({
      summary: {
        ...returns().summary,
        endValue: null,
        contributions: null,
        withdrawals: null,
        income: null,
        gain: null,
        netInvested: null,
        returnPercent: null,
        annualizedPercent: null,
      },
      sources: [
        {
          ...returns().sources[0],
          endValue: null,
          contributions: null,
          withdrawals: null,
          income: null,
          gain: null,
          returnPercent: null,
          includedInReturn: false,
          flags: ['missing_fx'],
        },
      ],
      flags: [{ code: 'missing_fx', detail: 'XTS' }],
    });

  it('prints dashes for the headline figures with no rate, and names the currency', () => {
    hook.data = unrated();

    render(<PerformanceTab range="1y" onRangeChange={vi.fn()} />);

    const kpis = within(screen.getByTestId('returns-kpis'));
    // Money in, value now, the gain and the percentage.
    expect(kpis.getAllByText('—')).toHaveLength(4);
    expect(kpis.queryByText('€0.00')).toBeNull();
    expect(screen.getByTestId('returns-flags')).toHaveTextContent('XTS');
  });

  it('prints dashes in the row of a source with no rate', () => {
    hook.data = unrated();

    render(<PerformanceTab range="1y" onRangeChange={vi.fn()} />);

    const table = within(screen.getByTestId('returns-sources'));
    // Value, net in, income, gain and return.
    expect(table.getAllByText('—')).toHaveLength(5);
    expect(table.queryByText('€0.00')).toBeNull();
  });
});
