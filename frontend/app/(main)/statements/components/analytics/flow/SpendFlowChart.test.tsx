import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SpendFlowChart } from './SpendFlowChart';

const useSpendFlow = vi.fn();
vi.mock('./useSpendFlow', () => ({
  useSpendFlow: (...args: unknown[]) => useSpendFlow(...args),
  useSpendFlowRange: () => ({ dateFrom: '2026-09-01', dateTo: '2026-09-30' }),
}));
const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
const resolveDocumentsHref = vi.hoisted(() => vi.fn());
vi.mock('@/app/(main)/statements/components/documents-for-rows', () => ({ resolveDocumentsHref }));
const appLocale = vi.hoisted(() => ({ current: 'en' }));
vi.mock('@/app/i18n', () => ({
  useLocale: () => ({ locale: appLocale.current }),
  useIntlayer: () => ({
    labels: { cfRatesNeeded: { value: 'No rate for {{currencies}}' } },
    missingRatesAction: { value: 'Add a rate' },
    setRateForDay: { value: 'Add a rate for {{day}}' },
  }),
}));
vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));
vi.mock('@/app/components/ui/EmptyStateIllustration', () => ({ EmptyStateIllustration: () => null }));
// The stub stands in for the echarts instance: the card only ever reaches it
// through `onChartReady`.
const dispatchAction = vi.fn();
const setOption = vi.fn();
const drawn = vi.hoisted(() => ({
  option: null as Record<string, unknown> | null,
  events: {} as Record<string, (params: Record<string, unknown>) => void>,
}));
vi.mock('@/app/components/ui/lazy-echarts', () => ({
  LazyECharts: ({
    option,
    onChartReady,
    onEvents,
  }: {
    option: Record<string, unknown>;
    onChartReady?: (instance: unknown) => void;
    onEvents?: typeof drawn.events;
  }) => {
    drawn.option = option;
    drawn.events = onEvents ?? {};
    onChartReady?.({ dispatchAction, setOption });
    return <div data-testid="sankey" />;
  },
}));

const props = {
  groupBy: 'category-merchant' as const,
  type: 'expense' as const,
  month: new Date(2026, 8, 1),
  resolvedTheme: 'light',
  title: 'Where the money goes',
  subtitle: 'From categorized transactions',
  chartLabels: {
    total: 'Total',
    uncategorised: 'Uncategorised',
    unknownMerchant: 'Unnamed',
    otherMerchants: 'Other ({{count}})',
    otherCategories: 'Other categories ({{count}})',
    noSubcategory: 'No subcategory',
  },
  emptyLabels: {
    emptyMonthSpend: 'Nothing spent in {{month}} yet',
    emptyMonthIncome: 'No income in {{month}} yet',
    emptyMonthHint: 'Upload a statement',
  },
  errorLabel: 'Could not load',
};

const flow = {
  total: 10,
  missing: [],
  currency: 'EUR',
  type: 'expense',
  dateFrom: '2026-09-01',
  nodes: [
    { id: 'total', kind: 'total', name: null, amount: 10, share: 1, color: null },
    { id: 'cat:a', kind: 'category', name: 'A', amount: 10, share: 1, color: null },
  ],
  links: [{ source: 'total', target: 'cat:a', value: 10 }],
};

describe('SpendFlowChart', () => {
  beforeEach(() => {
    appLocale.current = 'en';
    useSpendFlow.mockReset();
    router.push.mockReset();
    resolveDocumentsHref.mockReset();
    // jsdom has no ResizeObserver; the card only needs it to exist.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe(): void {}
        disconnect(): void {}
      },
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens the documents behind a band, in the chart period', async () => {
    useSpendFlow.mockReturnValue({ data: flow, isError: false });
    resolveDocumentsHref.mockResolvedValue('/statements/statement-1/edit');
    render(<SpendFlowChart {...props} />);

    drawn.events.click({ dataType: 'node', name: 'total' });
    drawn.events.click({
      dataType: 'edge',
      data: { source: 'cat:a', target: 'm:a:acme store - mop' },
    });

    await vi.waitFor(() => expect(router.push).toHaveBeenCalledWith('/statements/statement-1/edit'));
    expect(resolveDocumentsHref).toHaveBeenCalledTimes(1);
    expect(resolveDocumentsHref).toHaveBeenCalledWith(
      { categoryId: 'a', merchant: 'acme store - mop' },
      '2026-09-01',
      '2026-09-30',
    );
  });

  it('opens a tag’s own page from its node or band, and nothing from the rolled-up rest', () => {
    useSpendFlow.mockReturnValue({ data: flow, isError: false });
    render(<SpendFlowChart {...props} groupBy="tag" />);

    drawn.events.click({ dataType: 'node', name: 'tag:t-trip' });
    expect(router.push).toHaveBeenLastCalledWith('/tags/t-trip');
    drawn.events.click({ dataType: 'edge', data: { source: 'total', target: 'tag:t-work' } });
    expect(router.push).toHaveBeenLastCalledWith('/tags/t-work');
    drawn.events.click({ dataType: 'node', name: 'other:tags' });
    expect(router.push).toHaveBeenCalledTimes(2);
    expect(resolveDocumentsHref).not.toHaveBeenCalled();
  });

  it('blinks only the band a deep link names, never dimming the others', () => {
    vi.useFakeTimers();
    useSpendFlow.mockReturnValue({ data: flow, isError: false });
    dispatchAction.mockReset();
    setOption.mockReset();

    render(<SpendFlowChart {...props} flashNodeName="a" />);
    // Dimming the rest made the largest band flicker, which read as the pick.
    expect(setOption).toHaveBeenLastCalledWith({ series: [{ emphasis: { focus: 'none' } }] });
    act(() => {
      vi.advanceTimersByTime(5000);
    });

    const calls = dispatchAction.mock.calls.map(([payload]) => payload);
    expect(calls.map(payload => `${payload.type}:${payload.dataType}:${payload.dataIndex}`)).toEqual([
      'highlight:node:1',
      'highlight:edge:0',
      'showTip:node:1',
      'downplay:node:1',
      'downplay:edge:0',
      'highlight:node:1',
      'highlight:edge:0',
      'downplay:node:1',
      'downplay:edge:0',
      'hideTip:node:1',
    ]);
    // Hovering dims the rest again once the blinks are over.
    expect(setOption).toHaveBeenLastCalledWith({ series: [{ emphasis: { focus: 'adjacency' } }] });
  });

  it('does not blink for a category this month has no band for', () => {
    vi.useFakeTimers();
    useSpendFlow.mockReturnValue({ data: flow, isError: false });
    dispatchAction.mockReset();

    render(<SpendFlowChart {...props} flashNodeName="Travel" />);
    act(() => {
      vi.advanceTimersByTime(5000);
    });

    expect(dispatchAction).not.toHaveBeenCalled();
  });

  it('names the currency with no rate and keeps the total a dash', () => {
    useSpendFlow.mockReturnValue({
      data: { ...flow, total: null, missing: [{ currency: 'ZZM', firstDay: '2026-09-02' }] },
      isError: false,
    });
    render(<SpendFlowChart {...props} />);
    expect(screen.getByText(/No rate for ZZM/)).toBeInTheDocument();
    // The bands would be drawn without the unrated rows.
    expect(screen.queryByTestId('sankey')).toBeNull();
  });

  it('draws the sankey when there is a flow', () => {
    useSpendFlow.mockReturnValue({ data: flow, isError: false });
    render(<SpendFlowChart {...props} />);
    expect(screen.getByTestId('sankey')).toBeInTheDocument();
    expect(screen.getByText('From categorized transactions')).toBeInTheDocument();
  });

  it('names a system category in the reader\'s language', () => {
    appLocale.current = 'ru';
    useSpendFlow.mockReturnValue({
      data: {
        ...flow,
        nodes: [flow.nodes[0], { ...flow.nodes[1], name: 'Advertising' }],
      },
      isError: false,
    });
    render(<SpendFlowChart {...props} />);

    const series = (drawn.option?.series as Array<{ label: { formatter: (p: { name: string }) => string } }>)[0];
    expect(series.label.formatter({ name: 'cat:a' })).toMatch(/^\{n\|Реклама\}/);
  });

  it('keeps the fils of a three-decimal currency in a label under 100 (#2119)', () => {
    const amount = 15.803;
    useSpendFlow.mockReturnValue({
      data: {
        ...flow,
        currency: 'KWD',
        total: amount,
        nodes: [
          { ...flow.nodes[0], amount },
          { ...flow.nodes[1], amount },
        ],
      },
      isError: false,
    });
    render(<SpendFlowChart {...props} />);

    const series = (drawn.option?.series as Array<{ label: { formatter: (p: { name: string }) => string } }>)[0];
    expect(series.label.formatter({ name: 'cat:a' })).toContain('15.803');
  });

  it('keeps cents in a two-decimal currency', () => {
    useSpendFlow.mockReturnValue({
      data: { ...flow, nodes: [flow.nodes[0], { ...flow.nodes[1], amount: 15.8 }] },
      isError: false,
    });
    render(<SpendFlowChart {...props} />);

    const series = (drawn.option?.series as Array<{ label: { formatter: (p: { name: string }) => string } }>)[0];
    expect(series.label.formatter({ name: 'cat:a' })).toContain('15.80');
    expect(series.label.formatter({ name: 'cat:a' })).not.toContain('15.800');
  });

  it('says so when nothing matches the filters', () => {
    useSpendFlow.mockReturnValue({ data: { ...flow, nodes: [], links: [] }, isError: false });
    render(<SpendFlowChart {...props} />);
    expect(screen.getByText(/Nothing spent in .*2026 yet/)).toBeInTheDocument();
    expect(screen.getByText('Upload a statement')).toBeInTheDocument();
  });

  it('does not say "nothing spent" when every row of the month lacks a rate', () => {
    useSpendFlow.mockReturnValue({
      data: {
        ...flow,
        total: null,
        nodes: [],
        links: [],
        missing: [{ currency: 'ZZM', firstDay: '2026-09-02' }],
      },
      isError: false,
    });
    render(<SpendFlowChart {...props} />);
    expect(screen.getByText(/No rate for ZZM/)).toBeInTheDocument();
    expect(screen.queryByText(/Nothing spent in/)).not.toBeInTheDocument();
  });

  it('shows a sankey-shaped skeleton while loading', () => {
    useSpendFlow.mockReturnValue({ data: undefined, isError: false });
    render(<SpendFlowChart {...props} />);
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(screen.getByText('Where the money goes')).toBeInTheDocument();
  });

  it('keeps the skeleton while only the other flow is cached', () => {
    useSpendFlow.mockReturnValue({ data: flow, isError: false });
    render(<SpendFlowChart {...props} type="income" />);
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(screen.queryByTestId('sankey')).toBeNull();
  });

  it('shows the error instead of a skeleton forever', () => {
    useSpendFlow.mockReturnValue({ data: undefined, isError: true });
    render(<SpendFlowChart {...props} />);
    expect(screen.getByText('Could not load')).toBeInTheDocument();
  });
});
