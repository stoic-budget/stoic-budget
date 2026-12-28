// @vitest-environment jsdom
import { expectRateLink } from '@/app/test/rate-link';
import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ForecastResponse, Insight } from '@/app/lib/contracts';
import { insightPage } from '@/app/test/fixtures/contracts';
import { renderWithQuery } from '@/app/test/query-wrapper';
import { AdviceCard } from '../AdviceCard';
import { currentMonthKey } from '../month-end';
import { MoneyOwedCard } from '../MoneyOwedCard';
import { OverviewMonthProvider } from '../overview-month';
import { SafeToSpendTile } from '../SafeToSpendTile';
import { SectionSpanProvider } from '../section-span';
import { TaxesCard } from '../TaxesCard';

const apiGet = vi.hoisted(() => vi.fn());

vi.mock('@/app/lib/api', () => ({
  default: { get: apiGet, post: vi.fn() },
  apiBaseUrl: '/api/v1',
}));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
// Rows a paid edition adds to the Taxes card; none, as in the open-source build, unless a test sets some.
const taxRows = vi.hoisted(() => ({ current: [] as unknown[] }));
vi.mock('@/app/extensions/slots', () => ({ useDashboardTaxRows: () => taxRows.current }));
vi.mock('@/app/i18n', async () => {
  const { autoDictionary } = await import('./intlayer-mock');
  return { useIntlayer: () => autoDictionary(), useLocale: () => ({ locale: 'en' }) };
});
vi.mock('@/app/(main)/forecast/components/ForecastChart', () => ({
  ForecastChart: () => <div data-testid="forecast-chart" />,
}));
vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

const money = (value: number) => `${value} €`;

/** Answers each url with its own body; anything else fails like a missing route. */
function serve(routes: Record<string, unknown>) {
  apiGet.mockImplementation(async (url: string) => {
    if (url in routes) {
      return { data: routes[url] };
    }
    throw new Error(`no route ${url}`);
  });
}

function forecast(overrides: Partial<ForecastResponse> = {}): ForecastResponse {
  return {
    currency: 'EUR',
    profile: 'home',
    horizonDays: 90,
    openingBalance: 1200,
    closingBalance: 900,
    totalInflow: 3000,
    totalOutflow: 3300,
    totalEveryday: 1500,
    totalIrregularIncome: 0,
    days: [],
    events: [],
    lowestBalance: 140,
    lowestBalanceDate: '2026-10-29',
    shortfallDate: null,
    safeToSpend: { amount: 430, untilDate: '2026-10-31', nextIncomeDate: '2026-10-31' },
    runwayMonths: null,
    runwayChange: 1200,
    runwayDays: 365,
    everydayMonthly: 500,
    irregularIncomeMonthly: 0,
    monthlyIncome: 3000,
    monthlyExpense: 2800,
    monthsObserved: 6,
    caveats: [],
    recurringIncome: [],
    unscheduledCommitted: 0,
    ...overrides,
  };
}

function insight(overrides: Partial<Insight> & Pick<Insight, 'id' | 'title'>): Insight {
  return {
    type: 'spending.observation',
    category: 'spending',
    severity: 'info',
    message: `${overrides.title} message`,
    messageKey: null,
    messageParams: null,
    data: null,
    createdAt: '2026-10-13T08:00:00.000Z',
    ...overrides,
  };
}

beforeEach(() => {
  apiGet.mockReset();
});

describe('SafeToSpendTile', () => {
  it('shows what is safe to spend until payday and links to the forecast', async () => {
    serve({ '/forecast': forecast() });
    renderWithQuery(<SafeToSpendTile formatAmount={money} />);

    const value = await screen.findByText('430 €');
    expect(value.closest('a')).toHaveAttribute('href', '/forecast');
    expect(screen.getByText('safeToSpend')).toBeInTheDocument();
    expect(apiGet).toHaveBeenCalledWith(
      '/forecast',
      expect.objectContaining({ params: { days: 90 } }),
    );
  });

  it('reads the runway for a business and lists the low point with room', async () => {
    serve({ '/forecast': forecast({ profile: 'business', runwayMonths: 2 }) });
    renderWithQuery(
      <SectionSpanProvider value={6}>
        <SafeToSpendTile formatAmount={money} />
      </SectionSpanProvider>,
    );

    expect(await screen.findByText('runway')).toBeInTheDocument();
    expect(screen.queryByText('safeToSpend')).toBeNull();
    expect(screen.getByText('lowestBalance')).toBeInTheDocument();
  });

  it.each([
    ['growing over the year', { runwayMonths: null, shortfallDate: '2026-11-20' }],
    ['with months left at the average pace', { runwayMonths: 18, shortfallDate: '2026-11-20' }],
    ['growing, but short after the 90 days', { runwayShortfallDate: '2027-08-01' }],
  ])('says a business %s goes negative when it does', async (_case, outlook) => {
    serve({ '/forecast': forecast({ profile: 'business', ...outlook }) });
    const { container } = renderWithQuery(
      <SectionSpanProvider value={6}>
        <SafeToSpendTile formatAmount={money} />
      </SectionSpanProvider>,
    );

    expect(await screen.findByText('ShortfallOn')).toBeInTheDocument();
    expect(container.querySelector('.seneca-dashboard__stat-dot--negative')).not.toBeNull();
    expect(screen.queryByText('runwayGrowing')).toBeNull();
    expect(screen.queryByText('runwayMonths')).toBeNull();
    // The headline says it; the list under it does not repeat it.
    expect(screen.queryByText('shortfall')).toBeNull();
  });

  it('says a business balance is growing only when it stays above zero', async () => {
    serve({ '/forecast': forecast({ profile: 'business' }) });
    const { container } = renderWithQuery(
      <SectionSpanProvider value={6}>
        <SafeToSpendTile formatAmount={money} />
      </SectionSpanProvider>,
    );

    expect(await screen.findByText('runwayGrowing')).toBeInTheDocument();
    expect(container.querySelector('.seneca-dashboard__stat-dot--positive')).not.toBeNull();
    expect(screen.getByText('noShortfall')).toBeInTheDocument();
  });

  it('draws the projected balance as a sparkline in a narrow tile', async () => {
    const days = [900, 850, 1200].map((balance, index) => ({
      date: `2026-10-1${index + 3}`,
      inflow: 0,
      outflow: 0,
      everyday: 0,
      irregularIncome: 0,
      balance,
    }));
    serve({ '/forecast': forecast({ days }) });
    const { container } = renderWithQuery(
      <SectionSpanProvider value={3}>
        <SafeToSpendTile formatAmount={money} />
      </SectionSpanProvider>,
    );

    await screen.findByText('430 €');
    expect(container.querySelector('.seneca-dashboard__stat-spark svg')).not.toBeNull();
  });

  it('draws the forecast page chart in place of the sparkline with room', async () => {
    const days = [900, 850, 1200].map((balance, index) => ({
      date: `2026-10-1${index + 3}`,
      inflow: 0,
      outflow: 0,
      everyday: 0,
      irregularIncome: 0,
      balance,
    }));
    serve({ '/forecast': forecast({ days }) });
    const { container } = renderWithQuery(
      <SectionSpanProvider value={6}>
        <SafeToSpendTile formatAmount={money} />
      </SectionSpanProvider>,
    );

    expect(await screen.findByTestId('forecast-chart')).toBeInTheDocument();
    expect(container.querySelector('.seneca-dashboard__stat-spark')).toBeNull();
  });

  it('says it is today\'s figure while the Overview shows another month', async () => {
    serve({ '/forecast': forecast() });
    renderWithQuery(
      <OverviewMonthProvider value="2024-02">
        <SafeToSpendTile formatAmount={money} />
      </OverviewMonthProvider>,
    );

    expect(await screen.findByText('safeToSpend · Today')).toBeInTheDocument();
  });

  it('needs no note in the month we are in', async () => {
    serve({ '/forecast': forecast() });
    renderWithQuery(
      <OverviewMonthProvider value={currentMonthKey()}>
        <SafeToSpendTile formatAmount={money} />
      </OverviewMonthProvider>,
    );

    expect(await screen.findByText('safeToSpend')).toBeInTheDocument();
  });

  it('leads to the rates page while a currency has no rate', async () => {
    serve({ '/forecast': forecast({ missingRates: ['XTS'] }) });
    renderWithQuery(<SafeToSpendTile formatAmount={money} />);

    await screen.findByText('—');
    expectRateLink();
  });

  it('draws nothing when there is nothing to forecast from', async () => {
    serve({
      '/forecast': forecast({ events: [], everydayMonthly: 0, openingBalance: 0 }),
    });
    const { container } = renderWithQuery(<SafeToSpendTile formatAmount={money} />);

    await waitFor(() => expect(apiGet).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});

describe('MoneyOwedCard', () => {
  const bucket = {
    current: 100,
    days1to30: 50,
    days31to60: 0,
    days61to90: 0,
    days90plus: 0,
    total: 150,
    count: 2,
  };

  it('shows receivables with what is overdue, and the bills to pay', async () => {
    serve({
      '/invoices/ageing': {
        rows: [
          { ...bucket, clientId: 'c-1', clientName: 'Acme', currency: 'EUR', oldestDays: 12 },
        ],
        totals: [{ ...bucket, currency: 'EUR' }],
      },
    });
    renderWithQuery(<MoneyOwedCard payable={300} overduePayable={0} formatAmount={money} />);

    const owed = await screen.findByText('owedToYou');
    expect(owed.closest('a')).toHaveAttribute('href', '/invoices');
    expect(screen.getByText('youOwe').closest('a')).toHaveAttribute('href', '/statements/pay');
    expect(screen.getByText('overdueAmount')).toBeInTheDocument();
    expect(screen.getByText('nothingOverdue')).toBeInTheDocument();
  });

  it('counts overdue bills into what is owed, not only the ones still due', async () => {
    serve({ '/invoices/ageing': { rows: [], totals: [] } });
    renderWithQuery(<MoneyOwedCard payable={300} overduePayable={50} formatAmount={money} />);

    const row = (await screen.findByText('youOwe')).closest('a');
    expect(row).toHaveAttribute('href', '/statements/pay?status=overdue');
    expect(row).toHaveTextContent('350 €');
  });

  it('shows a card for bills that are all overdue', async () => {
    serve({ '/invoices/ageing': { rows: [], totals: [] } });
    renderWithQuery(<MoneyOwedCard payable={0} overduePayable={80} formatAmount={money} />);

    expect((await screen.findByText('youOwe')).closest('a')).toHaveTextContent('80 €');
  });

  it('draws nothing when no one owes anything either way', async () => {
    serve({ '/invoices/ageing': { rows: [], totals: [] } });
    const { container } = renderWithQuery(
      <MoneyOwedCard payable={0} overduePayable={0} formatAmount={money} />,
    );

    await waitFor(() => expect(apiGet).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});

describe('TaxesCard', () => {
  it('shows the reserve and the next return due, not the ones already filed', async () => {
    serve({
      '/tax/settings/reserve/amount': {
        currency: 'EUR',
        year: 2026,
        asOf: '2026-10-13',
        vat: { net: 400, outputTax: 600, inputTax: 200 },
        incomeTax: null,
        payments: { categoryId: null, amount: 0, count: 0 },
        total: 400,
        carriedOver: 0,
        missingRateCurrencies: [],
        missing: [],
      },
      '/tax/deadlines': [
        {
          kind: 'vat_return',
          periodStart: '2026-07-01',
          periodEnd: '2026-09-30',
          dueDate: '2026-10-10',
          daysLeft: -3,
          done: true,
          filedElsewhere: false,
          returnName: 'Filed Q3',
          basis: 'statute',
          checkedAt: '2026-10-01',
        },
        {
          kind: 'income_tax',
          periodStart: '2025-01-01',
          periodEnd: '2025-12-31',
          dueDate: '2026-11-02',
          daysLeft: 20,
          done: false,
          filedElsewhere: false,
          returnName: 'Income tax 2025',
          basis: 'statute',
          checkedAt: '2026-10-01',
        },
      ],
    });
    renderWithQuery(<TaxesCard />);

    const due = await screen.findByText('Income tax 2025');
    expect(due.closest('a')).toHaveAttribute('href', '/tax-declaration');
    expect(screen.getByText('reserveCaption')).toBeInTheDocument();
    expect(screen.queryByText('Filed Q3')).toBeNull();
  });

  it('leads from each unknown figure to the rate of its first missing day', async () => {
    serve({
      '/tax/settings/reserve/amount': {
        currency: 'EUR',
        year: 2026,
        asOf: '2026-09-30',
        vat: null,
        incomeTax: { percent: 20, earnings: null, amount: null },
        payments: { categoryId: null, amount: null, count: 0 },
        total: null,
        carriedOver: null,
        missingRateCurrencies: ['XTS'],
        missing: [{ currency: 'XTS', firstDay: '2026-03-04' }],
      },
      '/tax/deadlines': [],
    });
    renderWithQuery(<TaxesCard />);

    await waitFor(() => expect(screen.getAllByRole('link')).toHaveLength(1));
    expectRateLink('2026-03-04');
  });

  it('shows the rows an edition adds, even with nothing else to show', async () => {
    taxRows.current = [<div key="extra">Edition row</div>];
    serve({
      '/tax/settings/reserve/amount': { currency: 'EUR', year: 2026, vat: null, incomeTax: null, total: 0 },
      '/tax/deadlines': [],
    });
    renderWithQuery(<TaxesCard />);

    expect(await screen.findByText('Edition row')).toBeInTheDocument();
    taxRows.current = [];
  });

  it('draws nothing for a workspace with no tax setup', async () => {
    serve({
      '/tax/settings/reserve/amount': {
        currency: 'EUR',
        year: 2026,
        vat: null,
        incomeTax: null,
        total: 0,
      },
      '/tax/deadlines': [],
    });
    const { container } = renderWithQuery(<TaxesCard />);

    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(2));
    expect(container).toBeEmptyDOMElement();
  });
});

describe('AdviceCard', () => {
  it('shows the three most important pieces of advice', async () => {
    serve({
      '/insights': insightPage([
        insight({ id: 'i-1', title: 'A small note', data: { priority: 10 } }),
        insight({ id: 'i-2', title: 'A goal out of reach', data: { priority: 85 } }),
        insight({ id: 'i-3', title: 'A note without rank' }),
        insight({ id: 'i-4', title: 'The balance below zero', data: { priority: 100 } }),
        insight({ id: 'i-5', title: 'A warning', severity: 'warn', data: { priority: 200 } }),
      ]),
    });
    renderWithQuery(<AdviceCard />);

    await screen.findByText('The balance below zero');
    const titles = [...document.querySelectorAll('.seneca-dashboard__row-primary')].map(
      node => node.textContent,
    );
    expect(titles).toEqual(['The balance below zero', 'A goal out of reach', 'A small note']);
  });

  it('draws nothing without advice', async () => {
    serve({ '/insights': insightPage([]) });
    const { container } = renderWithQuery(<AdviceCard />);

    await waitFor(() => expect(apiGet).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
