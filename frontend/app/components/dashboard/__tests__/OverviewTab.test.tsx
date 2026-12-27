import type { DashboardData } from '@/app/hooks/useDashboard';
// @vitest-environment jsdom
import { fireEvent, type render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { formatMoney } from '@/app/lib/format-money';
import { budgetItem, categoryRef } from '@/app/test/fixtures/contracts';
import { renderWithQuery } from '@/app/test/query-wrapper';
import '../test-setup';
import { OverviewTab } from '../OverviewTab';

const apiGet = vi.hoisted(() => vi.fn());

// The card has its own test; here only what the Overview hands it matters.
vi.mock('../CashFlowCard', () => ({
  CashFlowCard: ({ activeMonth, days }: { activeMonth: string; days: unknown[] }) => (
    <div data-testid="cash-flow" data-days={days.length}>
      {activeMonth}
    </div>
  ),
}));

vi.mock('../DataCoverageCard', () => ({
  DataCoverageCard: () => <div data-testid="data-coverage" />,
}));
vi.mock('../TopPayeesCard', () => ({
  TopPayeesCard: ({ month }: { month: string }) => <div data-testid="top-payees">{month}</div>,
}));

// `apiBaseUrl` is read at module load by the goal cover thumbnail.
vi.mock('@/app/lib/api', () => ({ default: { get: apiGet }, apiBaseUrl: 'http://api.test/api/v1' }));

vi.mock('@/app/contexts/WorkspaceContext', () => ({
  useWorkspace: () => ({ currentWorkspace: { id: 'workspace-1' }, loading: false }),
}));

vi.mock('next-themes', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }));

// The spend calendar has its own test; here it only needs an authenticated user.
vi.mock('@/app/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'user-1' } }) }));

vi.mock('next/dynamic', () => ({
  default: () => () => <div data-testid="mock-echarts" />,
}));

vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children?: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock('@/app/i18n', async () => {
  const { autoDictionary, value } = await import('./intlayer-mock');
  return {
    useIntlayer: () =>
      autoDictionary({
        emptyTitle: value('Upload your first statement'),
        emptyCta: value('Parse statement'),
        income: value('Income'),
        spentLabel: value('Spent'),
        refundedInSpendingLabel: value('Money in filed under spending'),
        leftToSpendLabel: value('Left to spend'),
        netLabel: value('Net'),
        savingsRateLabel: value('Savings rate'),
        monthInProgress: value('Month in progress'),
        topPayeesTitle: value('Top payees'),
        viewAll: value('View all'),
        title: value('Recent transactions'),
        empty: value('No transactions this period'),
        emptyDescription: value('Nothing here yet'),
      }),
    useLocale: () => ({ locale: 'en' }),
  };
});

const baseData: DashboardData = {
  snapshot: {
    totalBalance: 0,
    income30d: 0,
    expense30d: 0,
    netFlow30d: 0,
    totalPayable: 0,
    totalOverdue: 0,
    unapprovedCash: 0,
    currency: 'KZT',
    missingRates: [],
    notCountedRates: [],
    missing: [],
  },
  actions: [],
  cashFlow: [],
  topMerchants: [],
  topCategories: [],
  recentTransactions: [],
  role: 'owner',
  range: 'month',
  dataHealth: {
    uncategorizedTransactions: 0,
    statementsWithErrors: 0,
    statementsPendingReview: 0,
    statementsPendingSubmit: 0,
    receiptsPendingReview: 0,
    unapprovedCash: 0,
    lastUploadDate: '2026-02-01T00:00:00.000Z',
    hasRows: true,
    parsingWarnings: 2,
  },
};

/** A workspace with nothing in it: no statement uploaded and no row from any source. */
const NOTHING_YET = { lastUploadDate: null, hasRows: false };

function renderTab(
  data: DashboardData,
  formatAmount: (value: number) => string = value => String(value),
  displayMonth: Date = new Date(2026, 1, 15),
): ReturnType<typeof render> {
  return renderWithQuery(
    <OverviewTab
      data={data}
      formatAmount={formatAmount}
      isLoading={false}
      displayMonth={displayMonth}
    />,
  );
}

describe('OverviewTab', () => {
  beforeEach(() => {
    apiGet.mockReset();
    apiGet.mockImplementation((url: string) =>
      Promise.resolve({ data: { data: url === '/budgets' ? [] : null } }),
    );
  });

  it('shows the onboarding CTA only for a workspace with no rows that never uploaded anything', () => {
    renderTab({ ...baseData, dataHealth: { ...baseData.dataHealth, ...NOTHING_YET } });

    const parseLink = screen.getByRole('link', { name: /parse statement/i });
    expect(parseLink.getAttribute('href')).toBe('/statements?openExpenseDrawer=scan&statementUpload=1');
    expect(screen.queryByText('Income')).not.toBeInTheDocument();
  });

  // #1754: invoice payments and hand-entered rows have no statement behind them.
  it("shows the month's figures for a workspace whose rows came without any statement upload", () => {
    const received = 'KZT 600,000';
    renderTab(
      { ...baseData, dataHealth: { ...baseData.dataHealth, lastUploadDate: null, hasRows: true } },
      () => received,
    );

    for (const label of ['Income', 'Spent', 'Net']) {
      expect(screen.getByText(label, { selector: '.seneca-dashboard__stat-label' })).toBeInTheDocument();
    }
    expect(document.body.textContent).toContain(received);
    expect(screen.queryByText('Upload your first statement')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /parse statement/i })).not.toBeInTheDocument();
  });

  it('keeps the figures for a workspace whose upload has no rows yet, such as one still being read', () => {
    renderTab({ ...baseData, dataHealth: { ...baseData.dataHealth, hasRows: false } });

    expect(screen.getByText('Income', { selector: '.seneca-dashboard__stat-label' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /parse statement/i })).not.toBeInTheDocument();
  });

  it('renders the KPI cards with formatted amounts for a month without transactions', () => {
    renderTab(baseData, () => 'KZT 1,025,215');

    for (const label of ['Income', 'Spent', 'Net']) {
      expect(screen.getByText(label, { selector: '.seneca-dashboard__stat-label' })).toBeInTheDocument();
    }
    expect(document.body.textContent).toContain('KZT 1,025,215');
    expect(document.body.textContent).not.toContain('KZT KZT 1,025,215');
    expect(screen.queryByRole('link', { name: /parse statement/i })).not.toBeInTheDocument();
    expect(screen.getByText('No transactions this period')).toBeInTheDocument();
  });

  it('shows a dash on income, spent and net while a currency has no rate, never a partial sum', () => {
    renderTab(
      {
        ...baseData,
        snapshot: {
          ...baseData.snapshot,
          income30d: null,
          expense30d: null,
          netFlow30d: null,
          totalPayable: null,
          totalOverdue: null,
          notCountedRates: ['ZZM'],
        },
      },
      () => 'KZT 1,025,215',
    );

    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(3);
    expect(document.body.textContent).not.toContain('KZT 1,025,215');
  });

  it("puts the month's top payees where the top categories were, opening Payees on that month", () => {
    renderTab(baseData);

    expect(screen.getByTestId('top-payees')).toHaveTextContent('2026-02');
    const card = screen.getByText('Top payees').closest('.seneca-dashboard__card') as HTMLElement;
    expect(within(card).getByRole('link', { name: /View all/ })).toHaveAttribute(
      'href',
      expect.stringContaining('/statements/payees?month=2026-02'),
    );
  });

  it('marks the net by sign with a dot, keeping the figure ink, and gives its savings rate', () => {
    renderTab({
      ...baseData,
      snapshot: { ...baseData.snapshot, income30d: 1000, expense30d: 1500 },
    });

    const figure = screen.getByText('−500');
    const tile = figure.closest('.seneca-dashboard__stat');
    expect(tile?.querySelector('.seneca-dashboard__stat-dot--negative')).not.toBeNull();
    expect(figure).not.toHaveClass('seneca-dashboard__stat-value--negative');
    expect(tile).toHaveTextContent('Savings rate: -50%');
  });

  it('leaves zero figures neutral', () => {
    renderTab({
      ...baseData,
      snapshot: { ...baseData.snapshot, income30d: 0, expense30d: 0 },
    });

    expect(document.querySelector('.seneca-dashboard__stat-dot')).toBeNull();
  });

  it('gives no savings rate when there is no income to keep a share of', () => {
    renderTab({
      ...baseData,
      snapshot: { ...baseData.snapshot, income30d: 0, expense30d: 0 },
    });

    expect(document.body).not.toHaveTextContent('Savings rate');
  });

  it('says under the savings rate that the current month is not over yet', () => {
    const now = new Date();
    renderTab(
      { ...baseData, snapshot: { ...baseData.snapshot, income30d: 1941, expense30d: 18 } },
      undefined,
      new Date(now.getFullYear(), now.getMonth(), 1),
    );

    const note = screen.getByText('Month in progress');
    expect(note.className).toBe('seneca-dashboard__stat-note');
    expect(note.closest('.seneca-dashboard__stat')?.textContent).toContain('Savings rate');
  });

  it('leaves a past month without the in-progress note', () => {
    renderTab(baseData);

    expect(screen.queryByText('Month in progress')).not.toBeInTheDocument();
  });

  it('hosts the cash flow and the month close, but no quick actions or upload zone', () => {
    renderTab(baseData);

    expect(screen.getByTestId('cash-flow')).toHaveTextContent('2026-02');
    expect(screen.getByText('sections.monthClose')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/quick actions|parsingIssuesFound/i);
    expect(screen.queryByRole('link', { name: /openExpenseDrawer/ })).not.toBeInTheDocument();
  });

  it("hands the cash flow card the picked month's days", () => {
    const cashFlow = [
      { date: '2026-02-01', income: 100, expense: 0, budgeted: 0 },
      { date: '2026-02-02', income: 0, expense: 40, budgeted: 0 },
    ];
    renderTab({ ...baseData, cashFlow });

    expect(screen.getByTestId('cash-flow')).toHaveAttribute('data-days', String(cashFlow.length));
  });

  it('deep-links the recent-transactions "view all" link to the transactions of the selected month', () => {
    renderTab(baseData);

    const links = screen.getAllByRole('link', { name: /view all/i });
    const hrefs = links.map(link => link.getAttribute('href'));
    expect(hrefs.some(href => href?.startsWith('/statements/submit'))).toBe(false);
    const recentTransactionsLink = links.find(link =>
      link.getAttribute('href')?.startsWith('/statements/transactions'),
    );
    // The transaction list, not the documents; a past month is marked, so the list warns it is not the present.
    expect(recentTransactionsLink?.getAttribute('href')).toBe(
      '/statements/transactions?month=2026-02&asOf=2026-02',
    );
  });

  it('renders budget and subscriptions cards below the main row once their fetches resolve', async () => {
    apiGet.mockImplementation((url: string) => {
      if (url === '/budgets') {
        return Promise.resolve({
          data: {
            data: [
              budgetItem({
                id: 'b1',
                name: 'Marketing',
                category: categoryRef({ id: 'c1', name: 'Marketing' }),
                spentAmount: 90,
                percentUsed: 90,
                currency: 'KZT',
              }),
            ],
          },
        });
      }
      if (url === '/subscriptions/month-status') {
        return Promise.resolve({
          data: {
            data: {
              currency: 'KZT',
              month: '2026-03',
              paidAmount: 200,
              paidCount: 1,
              unpaidAmount: 300,
              unpaidCount: 2,
              paidByCurrency: [{ currency: 'KZT', amount: 200 }],
              unpaidByCurrency: [{ currency: 'KZT', amount: 300 }],
              items: [
                {
                  subscriptionId: 'sub-1',
                  vendorName: 'ACME Music',
                  vendorDomain: null,
                  amount: 300,
                  paid: false,
                  nextChargeDate: '2026-03-28',
                },
              ],
            },
          },
        });
      }
      return Promise.resolve({ data: null });
    });

    renderTab(baseData);

    await waitFor(() => {
      expect(screen.getByText('Marketing')).toBeInTheDocument();
      expect(screen.getByText('300')).toBeInTheDocument();
    });
    // The figure stays neutral; a budget in its last tenth marks its bar instead.
    expect(screen.getByText('90%').className).toBe('seneca-dashboard__budget-pct');
    expect(
      screen.getByText('90%').closest('.seneca-dashboard__budget-row')?.querySelector('[data-tone]')
        ?.getAttribute('data-tone'),
    ).toBe('near');
  });
});

describe('OverviewTab spent tile', () => {
  const SPENT = 15;
  const dataWithSpending: DashboardData = {
    ...baseData,
    snapshot: { ...baseData.snapshot, expense30d: SPENT },
  };
  const NONE = { month: '2026-02', currency: 'USD', budgeted: false, allowed: 0, spent: 0, left: 0, unconverted: [] as string[] };
  /** What the server counted over the month: every budget, each row once (#658). */
  const counted = (figures: Partial<typeof NONE>) => ({ ...NONE, budgeted: true, ...figures });

  function answerLeft(left: typeof NONE | 'fails'): void {
    apiGet.mockReset();
    apiGet.mockImplementation((url: string) => {
      if (url === '/budgets/left-to-spend') {
        return left === 'fails' ? Promise.reject(new Error('offline')) : Promise.resolve({ data: { data: left } });
      }
      return Promise.resolve({ data: { data: url === '/budgets' ? [] : null } });
    });
  }

  /** The tile once the figure is in: it replaces the spinner. */
  async function spentTile(): Promise<HTMLElement> {
    await waitFor(() =>
      expect(apiGet).toHaveBeenCalledWith(
        '/budgets/left-to-spend',
        expect.objectContaining({ params: { month: '2026-02' } }),
      ),
    );
    // A wide tile also names what was spent among its details; this is its label.
    const label = await screen.findByText(/^(Spent|Left to spend)$/, {
      selector: '.seneca-dashboard__stat-label',
    });
    const tile = label.closest('.seneca-dashboard__stat') as HTMLElement;
    await waitFor(() => expect(tile.querySelector('.seneca-dashboard__stat-value')?.textContent).not.toBe(''));
    return tile;
  }

  const figure = (tile: HTMLElement) =>
    tile.querySelector('.seneca-dashboard__stat-value')?.textContent;

  it('shows what was spent while no budget governs the month', async () => {
    answerLeft(NONE);
    renderTab(dataWithSpending);

    const tile = await spentTile();
    expect(tile).toHaveTextContent('Spent');
    expect(figure(tile)).toBe(String(SPENT));
    expect(screen.queryByText('Left to spend')).not.toBeInTheDocument();
  });

  it('names the money in filed under spending only when spending is below zero', async () => {
    answerLeft(NONE);
    const { unmount } = renderTab({
      ...baseData,
      snapshot: { ...baseData.snapshot, expense30d: SPENT, refunded30d: 30 },
    });
    await spentTile();
    expect(screen.queryByText('Money in filed under spending')).toBeNull();
    unmount();

    answerLeft(NONE);
    renderTab({
      ...baseData,
      snapshot: { ...baseData.snapshot, expense30d: -692, refunded30d: 2200 },
    });
    await spentTile();
    expect(await screen.findByText('Money in filed under spending')).toBeInTheDocument();
  });

  it('keeps showing what was spent when the figure cannot be had', async () => {
    answerLeft('fails');
    renderTab(dataWithSpending);

    const tile = await spentTile();
    await waitFor(() => expect(figure(tile)).toBe(String(SPENT)));
    expect(screen.queryByText('Left to spend')).not.toBeInTheDocument();
  });

  it('turns into what is left to spend once a budget covers the month', async () => {
    answerLeft(counted({ currency: 'KZT', allowed: 100, spent: 40, left: 60 }));
    renderTab(dataWithSpending);

    await screen.findByText('Left to spend');
    const tile = await spentTile();
    expect(figure(tile)).toBe(formatMoney(60, 'KZT', 'en'));
  });

  it('marks the tile when the month went over its budgets', async () => {
    answerLeft(counted({ allowed: 100, spent: 130, left: -30 }));
    renderTab(dataWithSpending);

    await screen.findByText('Left to spend');
    const tile = await spentTile();
    expect(figure(tile)).toBe(formatMoney(-30, 'USD', 'en'));
    expect(tile.querySelector('.seneca-dashboard__stat-dot--negative')).not.toBeNull();
    expect(tile.querySelector('.seneca-dashboard__stat-value--negative')).not.toBeNull();
    expect(tile.querySelector('.seneca-dashboard__budget-bar[data-tone="over"]')).not.toBeNull();
  });

  it('shows how much of the budget is used, and turns ochre in its last tenth', async () => {
    answerLeft(counted({ allowed: 100, spent: 95, left: 5 }));
    renderTab(dataWithSpending);

    await screen.findByText('Left to spend');
    const tile = await spentTile();
    const bar = tile.querySelector('.seneca-dashboard__stat-meter [role="progressbar"]');
    expect(bar?.getAttribute('aria-valuenow')).toBe('95');
    expect(tile.querySelector('.seneca-dashboard__stat-value--warning')).not.toBeNull();
  });

  it('keeps the figure ink while the budget is far from its limit', async () => {
    answerLeft(counted({ allowed: 100, spent: 40, left: 60 }));
    renderTab(dataWithSpending);

    await screen.findByText('Left to spend');
    const tile = await spentTile();
    expect(tile.querySelector('.seneca-dashboard__stat-meter')).not.toBeNull();
    expect(tile.querySelector('[class*="seneca-dashboard__stat-value--"]')).toBeNull();
  });

  it('names a currency left out for want of a rate', async () => {
    answerLeft(counted({ allowed: 100, spent: 40, left: 60, unconverted: ['EUR'] }));
    renderTab(dataWithSpending);

    await screen.findByText('Left to spend');
    const tile = await spentTile();
    expect(tile).toHaveTextContent('EUR');
  });
});

describe('OverviewTab getting started checklist', () => {
  const progress = {
    hasUpload: false,
    hasWallet: false,
    hasCustomCategories: false,
    hasBudget: false,
    hasGoal: false,
    telegramAvailable: false,
    hasTelegram: false,
  };

  beforeEach(() => {
    apiGet.mockReset();
    apiGet.mockImplementation((url: string) => {
      if (url === '/dashboard/setup-progress') {
        return Promise.resolve({ data: progress });
      }
      if (url === '/view-preferences/onboarding') {
        return Promise.resolve({ data: { state: null } });
      }
      return Promise.resolve({ data: { data: url === '/budgets' ? [] : null } });
    });
  });

  it('sits above the empty state of a workspace that never uploaded anything', async () => {
    renderTab({ ...baseData, dataHealth: { ...baseData.dataHealth, ...NOTHING_YET } });

    expect(await screen.findByText('exploreOnMyOwn')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /parse statement/i })).toBeInTheDocument();
  });

  it('is not shown to a viewer', async () => {
    renderTab({
      ...baseData,
      role: 'viewer',
      dataHealth: { ...baseData.dataHealth, ...NOTHING_YET },
    });

    await waitFor(() => expect(apiGet).toHaveBeenCalled());
    expect(apiGet).not.toHaveBeenCalledWith('/dashboard/setup-progress', expect.anything());
    expect(screen.queryByText('exploreOnMyOwn')).not.toBeInTheDocument();
  });
});
