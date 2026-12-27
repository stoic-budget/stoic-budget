// @vitest-environment jsdom
import { expectRateLink } from '@/app/test/rate-link';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestQueryClient } from '@/app/test/query-wrapper';

const options = vi.hoisted(() => [] as Array<Record<string, unknown>>);
/** Charts created: ECharts plays a sankey's line reveal only on a chart's first draw. */
const mounts = vi.hoisted(() => ({ count: 0 }));
const fetchMap = vi.hoisted(() => vi.fn());
const clicks = vi.hoisted(() => ({ current: (_params: object) => {} }));
const router = vi.hoisted(() => ({ push: vi.fn() }));
const resolveDocumentsHref = vi.hoisted(() => vi.fn());
/** The workspace's month rule: the calendar month unless a test sets one. */
const payPeriods = vi.hoisted(() => ({
  context: undefined as { monthStart: { kind: 'day'; day: number } } | undefined,
}));

vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/app/hooks/usePayPeriods', () => ({ usePayPeriods: () => payPeriods }));
// The present month, fixed, so September is a past one.
vi.mock('../use-period-label', () => ({ usePresentPeriod: () => ({ current: '2026-12' }) }));
vi.mock('@/app/(main)/statements/components/documents-for-rows', () => ({ resolveDocumentsHref }));

vi.mock('@/app/components/ui/lazy-echarts', () => ({
  LazyECharts: ({
    option,
    onEvents,
  }: {
    option: Record<string, unknown>;
    onEvents: { click: (params: object) => void };
  }) => {
    options.push(option);
    clicks.current = onEvents.click;
    React.useEffect(() => {
      mounts.count += 1;
    }, []);
    return <div data-testid="flow-chart" />;
  },
}));
vi.mock('@/app/(main)/statements/components/analytics/flow/SpendFlowSkeleton', () => ({
  SpendFlowSkeleton: () => <div data-testid="flow-skeleton" />,
}));
vi.mock('@/app/lib/query-fn-schema', () => ({ apiQueryDecoded: fetchMap }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/hooks/useIsMobile', () => ({ useIsMobile: () => false }));
vi.mock('next-themes', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }));
vi.mock('@/app/lib/privacy-mode', () => ({ usePrivacyMode: () => false }));
// Stable, as the real hook's useCallback is.
const categoryName = vi.hoisted(() => (name: string) => name);
vi.mock('@/app/lib/use-category-name', () => ({ useCategoryName: () => categoryName }));
vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({
    missingRatesAction: { value: 'Set a rate' },
    other: { value: 'Other' },
    flowOther: { value: 'Other' },
    empty: 'No cash flow data yet',
    missingRates: { value: 'No rate for {{currencies}}' },
  }),
}));

import { CashFlowFlow } from '../CashFlowFlow';
import { OverviewMonthProvider } from '../overview-month';

/** One month's flow: a payer, the total and one category. */
const flowOf = (income: number) => ({
  sankey: {
    nodes: [
      { id: 'source:ACME Payroll', name: 'ACME Payroll', kind: 'source' },
      { id: 'total', name: 'Total', kind: 'total' },
      { id: 'cat:food', name: 'Food', kind: 'category' },
    ],
    links: [
      { source: 'source:ACME Payroll', target: 'total', value: income },
      { source: 'total', target: 'cat:food', value: income },
    ],
  },
  missingRates: [],
  period: { from: '2026-09-01', to: '2026-09-30' },
});

describe('CashFlowFlow', () => {
  beforeEach(() => {
    payPeriods.context = undefined;
  });

  it('keeps the last month on screen while the next loads, then draws it in a short take', async () => {
    let finishNext: (value: unknown) => void = () => {};
    fetchMap.mockImplementation(({ params }: { params: { dateFrom: string } }) =>
      params.dateFrom.startsWith('2026-09')
        ? Promise.resolve(flowOf(900))
        : new Promise(resolve => {
            finishNext = resolve;
          }),
    );
    const client = createTestQueryClient();
    // The same tree both times: the dashboard keeps the card mounted while the month changes.
    const at = (month: string) => (
      <QueryClientProvider client={client}>
        <CashFlowFlow month={month} formatAmount={String} />
      </QueryClientProvider>
    );
    const view = render(at('2026-09'));

    await screen.findByTestId('flow-chart');
    // The first month opens with the full animation, ECharts' own.
    expect(options.at(-1)?.animationDuration).toBeUndefined();
    const drawnFirst = options.at(-1);

    view.rerender(at('2026-10'));
    // No skeleton and no redraw of the old month while the next one loads.
    expect(screen.queryByTestId('flow-skeleton')).toBeNull();
    expect(screen.getByTestId('flow-chart')).toBeInTheDocument();
    expect(options.at(-1)).toBe(drawnFirst);
    expect(mounts.count).toBe(1);

    finishNext(flowOf(1200));
    await waitFor(() => expect(options.at(-1)).not.toBe(drawnFirst));
    // A fresh chart, so the reveal plays, and a short one.
    expect(mounts.count).toBe(2);
    expect(options.at(-1)).toMatchObject({ animationDuration: 400 });
  });

  it('draws no flow while a currency has no rate, only says which', async () => {
    fetchMap.mockResolvedValue({ ...flowOf(900), missingRates: ['CHF'] });
    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <CashFlowFlow month="2026-09" formatAmount={String} />
      </QueryClientProvider>,
    );

    expect(await screen.findByText(/No rate for CHF/)).toBeInTheDocument();
    expectRateLink();
    expect(screen.queryByTestId('flow-chart')).toBeNull();
  });

  it('opens a category from its node or band, for the period on screen', async () => {
    fetchMap.mockImplementation(({ params }: { params: { dateFrom: string } }) =>
      params.dateFrom.startsWith('2026-09') ? Promise.resolve(flowOf(900)) : new Promise(() => {}),
    );
    resolveDocumentsHref.mockResolvedValue('/statements/statement-1/edit');
    router.push.mockClear();
    const client = createTestQueryClient();
    const at = (month: string) => (
      <QueryClientProvider client={client}>
        <CashFlowFlow month={month} formatAmount={String} />
      </QueryClientProvider>
    );
    const view = render(at('2026-09'));
    await screen.findByTestId('flow-chart');
    // October is still loading: September is what gets clicked.
    view.rerender(at('2026-10'));

    clicks.current({ dataType: 'node', name: 'cat:food' });
    clicks.current({ dataType: 'edge', data: { source: 'total', target: 'cat:food' } });

    await waitFor(() => expect(router.push).toHaveBeenCalledTimes(2));
    expect(router.push).toHaveBeenLastCalledWith('/statements/statement-1/edit');
    expect(resolveDocumentsHref).toHaveBeenLastCalledWith(
      { categoryId: 'food' },
      '2026-09-01',
      '2026-09-30',
    );
  });

  it('sends Other to Reports and leaves sources and the total alone', async () => {
    fetchMap.mockResolvedValue(flowOf(900));
    resolveDocumentsHref.mockClear();
    router.push.mockClear();
    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <CashFlowFlow month="2026-09" formatAmount={String} />
      </QueryClientProvider>,
    );
    await screen.findByTestId('flow-chart');

    clicks.current({ dataType: 'node', name: 'source:ACME Payroll' });
    clicks.current({ dataType: 'node', name: 'total' });
    clicks.current({ dataType: 'edge', data: { source: 'source:ACME Payroll', target: 'total' } });
    expect(router.push).not.toHaveBeenCalled();

    clicks.current({ dataType: 'node', name: 'cat:__other__' });
    expect(router.push).toHaveBeenCalledWith(
      '/reports?tab=cash-flow&from=2026-09-01&to=2026-09-30',
    );
    expect(resolveDocumentsHref).not.toHaveBeenCalled();
  });

  it('marks Other as a past month, the way View all does', async () => {
    fetchMap.mockResolvedValue(flowOf(900));
    router.push.mockClear();
    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <OverviewMonthProvider value="2026-09">
          <CashFlowFlow month="2026-09" formatAmount={String} />
        </OverviewMonthProvider>
      </QueryClientProvider>,
    );
    await screen.findByTestId('flow-chart');

    clicks.current({ dataType: 'node', name: 'cat:__other__' });

    expect(router.push).toHaveBeenCalledWith(
      '/reports?tab=cash-flow&from=2026-09-01&to=2026-09-30&asOf=2026-09',
    );
  });

  it("asks for the period's own days when months start on the 20th", async () => {
    // "January 2027" is 20 Dec 2026 – 19 Jan 2027, not 1–31 January.
    payPeriods.context = { monthStart: { kind: 'day', day: 20 } };
    fetchMap.mockReset().mockResolvedValue(flowOf(900));
    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <CashFlowFlow month="2027-01" formatAmount={String} />
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(fetchMap).toHaveBeenCalledWith(
        expect.objectContaining({ params: { dateFrom: '2026-12-20', dateTo: '2027-01-19' } }),
      ),
    );
  });
});
