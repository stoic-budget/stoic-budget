// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '@/app/test/query-wrapper';
import { AllTransactionsView } from './AllTransactionsView';

const search = vi.hoisted(() => ({ value: '' }));
const overviewCurrency = vi.hoisted(() => ({ value: 'EUR' }));
const payPeriods = vi.hoisted(() => ({
  context: undefined as { monthStart: { kind: 'day'; day: number } } | undefined,
}));
const titleSpan = vi.hoisted(() => vi.fn());
/** The periods the rows and the pies were last asked for. */
const listed = vi.hoisted(() => vi.fn());
const overviewed = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/statements/transactions',
  useSearchParams: () => new URLSearchParams(search.value),
}));
vi.mock('../use-all-transactions', () => ({
  PAGE_SIZE: 50,
  useAllTransactions: (period: unknown) => {
    listed(period);
    return { isPending: false, isError: false, data: { data: [], total: 0 } };
  },
  useTransactionsOverview: (period: unknown) => {
    overviewed(period);
    return {
      isPending: false,
      data: { currency: overviewCurrency.value, months: [], categories: [] },
    };
  },
}));
vi.mock('@/app/lib/query-fn-schema', () => ({ apiQueryDecoded: () => Promise.resolve([]) }));
vi.mock('@/app/(main)/budgets/hooks/useBudgetsPage', () => ({ fetchBudgets: async () => [] }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/hooks/usePayPeriods', () => ({ usePayPeriods: () => payPeriods }));
vi.mock('@/app/components/transactions/hooks/useWorkspaceMembers', () => ({ useWorkspaceMembers: () => [] }));
vi.mock('@/app/hooks/useTags', () => ({ useTags: () => ({ data: [] }) }));
vi.mock('@/app/contexts/WorkspaceContext', () => ({
  useWorkspace: () => ({ currentWorkspace: { currency: 'EUR' } }),
}));
vi.mock('@/app/components/transactions/DetailsDrawer', () => ({ default: () => null }));
vi.mock('./OverviewPies', () => ({
  OverviewPies: ({ formatAmount }: { formatAmount: (value: number) => string }) => (
    <p data-testid="pie">{formatAmount(4800)}</p>
  ),
}));
vi.mock('../../components/TransactionsPageTitle', () => ({
  TransactionsPageTitle: ({ span }: { span: unknown }) => {
    titleSpan(span);
    return null;
  },
}));

/** The query the page last put in the URL. */
const replaceState = vi.spyOn(window.history, 'replaceState');
const lastUrl = () =>
  new URLSearchParams(String(replaceState.mock.lastCall?.[2]).split('?')[1] ?? '');

describe('All transactions period', () => {
  beforeEach(() => {
    replaceState.mockReset();
    titleSpan.mockReset();
    listed.mockReset();
    overviewed.mockReset();
    payPeriods.context = undefined;
    overviewCurrency.value = 'EUR';
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("stops naming the dashboard's month once another period is picked", () => {
    search.value = 'month=2026-02&asOf=2026-02';
    renderWithQuery(<AllTransactionsView />);

    fireEvent.click(screen.getByRole('button', { name: 'Show everything' }));

    expect(Object.fromEntries(lastUrl())).toEqual({ all: '1' });
  });

  it("shows the workspace's own month when it starts on another day", () => {
    search.value = 'month=2026-02';
    payPeriods.context = { monthStart: { kind: 'day', day: 15 } };
    renderWithQuery(<AllTransactionsView />);

    expect(titleSpan).toHaveBeenLastCalledWith({
      kind: 'between',
      from: new Date('2026-02-15T00:00:00'),
      to: new Date('2026-03-14T00:00:00'),
    });
  });

  it('opens the workspace month today falls in when the address names none', () => {
    // Months from the 10th, on 5 January: still December's month, 10 Dec – 9 Jan.
    vi.useFakeTimers({ now: new Date(2027, 0, 5, 12), toFake: ['Date'] });
    search.value = '';
    payPeriods.context = { monthStart: { kind: 'day', day: 10 } };
    renderWithQuery(<AllTransactionsView />);

    expect(titleSpan).toHaveBeenLastCalledWith({
      kind: 'between',
      from: new Date('2026-12-10T00:00:00'),
      to: new Date('2027-01-09T00:00:00'),
    });
  });

  // Today 23 December 2026. Months from the 20th: the current period is 20 Dec – 19 Jan,
  // named January 2027, the one the dashboard opens on.
  const december23 = new Date(2026, 11, 23, 12);

  it('lists, sums and names the current period when months start on the 20th', () => {
    vi.useFakeTimers({ now: december23, toFake: ['Date'] });
    search.value = '';
    payPeriods.context = { monthStart: { kind: 'day', day: 20 } };
    renderWithQuery(<AllTransactionsView />);

    const january = { kind: 'month', month: '2027-01' };
    expect(listed).toHaveBeenLastCalledWith(january);
    expect(overviewed).toHaveBeenLastCalledWith(january);
    expect(titleSpan).toHaveBeenLastCalledWith({
      kind: 'between',
      from: new Date('2026-12-20T00:00:00'),
      to: new Date('2027-01-19T00:00:00'),
    });
  });

  it('keeps the calendar month when months start on the 1st', () => {
    vi.useFakeTimers({ now: december23, toFake: ['Date'] });
    search.value = '';
    renderWithQuery(<AllTransactionsView />);

    const december = { kind: 'month', month: '2026-12' };
    expect(listed).toHaveBeenLastCalledWith(december);
    expect(overviewed).toHaveBeenLastCalledWith(december);
  });

  it('formats the pies in the currency their figures are in', () => {
    search.value = 'month=2026-02';
    // Still the answer from before the workspace moved to EUR.
    overviewCurrency.value = 'USD';
    renderWithQuery(<AllTransactionsView />);

    expect(screen.getByTestId('pie').textContent).toContain('$');
    expect(screen.getByTestId('pie').textContent).not.toContain('€');
  });
});
