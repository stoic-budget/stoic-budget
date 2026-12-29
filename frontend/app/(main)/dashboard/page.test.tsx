import { fireEvent, render, screen } from '@testing-library/react';
// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/app/test/setup';
import DashboardPage from './page';

const replace = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());
const effectivePeriod = vi.hoisted(() => ({ current: null as string | null }));

const searchParams = vi.hoisted(() => ({ current: new URLSearchParams() }));
/** The workspace's month rule: a calendar month unless a test sets one. */
const payPeriods = vi.hoisted(() => ({
  data: undefined,
  context: undefined as { monthStart: { kind: 'day'; day: number } } | undefined,
}));
/** The saved Overview arrangement: `undefined` while it loads, `null` when nothing was saved. */
const savedLayout = vi.hoisted(() => ({ current: null as Record<string, unknown> | null | undefined }));

// Reads the Review counts through React Query; its own test covers it.

vi.mock('@/app/components/insights/AlertBanner', () => ({ AlertBanner: () => null }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  usePathname: () => '/dashboard',
  useSearchParams: () => searchParams.current,
}));

vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children?: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock('@/app/components/icons', () => ({
  CheckCircle2: () => <span data-testid="check-circle-icon" />,
  CircleAlert: () => <span data-testid="circle-alert-icon" />,
  ExternalLink: () => <span data-testid="external-link-icon" />,
  ListChecks: () => <span data-testid="list-checks-icon" />,
  RefreshCcw: () => <span data-testid="refresh-icon" />,
  Plus: () => <span data-testid="plus-icon" />,
  ArrowRight: () => <span data-testid="arrow-right-icon" />,
  ChevronLeft: () => <span data-testid="chevron-left-icon" />,
  ChevronRight: () => <span data-testid="chevron-right-icon" />,
}));

// The heading reads the whole sidebar config; it has tests of its own.
vi.mock('@/app/components/ui/page-title', () => ({ PageTitle: () => null }));
vi.mock('./components/PluginShortcuts', () => ({ PluginShortcuts: () => null }));

vi.mock('@/app/components/ui/snapshot-skeleton/SnapshotSkeleton', () => ({
  SnapshotSkeleton: ({ loading, children }: { loading: boolean; children?: React.ReactNode }) =>
    loading ? <div role="status" /> : children,
}));

vi.mock('@/app/components/dashboard/use-overview-layout-state', () => ({
  useOverviewLayoutState: () => ({ state: savedLayout.current, save: vi.fn() }),
}));

vi.mock('@/app/components/dashboard/OverviewTab', () => ({
  OverviewTab: () => <div>Overview tab</div>,
}));

// The workspace's month rule is a request of its own; a calendar month here.
vi.mock('@/app/hooks/usePayPeriods', () => ({
  usePayPeriods: () => payPeriods,
}));

vi.mock('@/app/contexts/WorkspaceContext', () => ({
  useWorkspace: () => ({
    currentWorkspace: { id: 'workspace-1' },
    loading: false,
  }),
}));

vi.mock('@/app/hooks/useAuth', () => ({
  useAuth: () => ({
    user: {
      id: 'user-1',
      name: 'Symon',
      onboardingCompletedAt: '2026-01-01T00:00:00.000Z',
    },
    loading: false,
  }),
}));

vi.mock('@/app/hooks/useDashboard', () => ({
  useDashboard: () => ({
    data: {
      snapshot: {
        currency: 'KZT',
      },
      dataHealth: {
        statementsPendingReview: 0,
        lastUploadDate: '2026-01-01T00:00:00.000Z',
        hasData: true,
      },
      effectiveSince: null,
      effectiveEndDate: null,
    },
    isPending: false,
    isFetching: false,
    error: null,
    refetch: refresh,
    range: '30d',
  }),
}));

vi.mock('@/app/hooks/useIsMobile', () => ({
  useIsMobile: () => false,
}));

vi.mock('@/app/hooks/usePullToRefresh', () => ({
  usePullToRefresh: () => ({
    handlers: {},
    pullDistance: 0,
    isRefreshing: false,
    isReadyToRefresh: false,
  }),
}));

vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({
    greeting: {
      fallbackName: { value: 'User' },
      upToDate: {
        subtitle: { value: 'Hello {name}' },
      },
    },
    statusHeading: {
      allClear: { value: 'All good' },
    },
    refresh: {
      loading: { value: 'Loading' },
      ready: { value: 'Ready' },
      idle: { value: 'Idle' },
    },
    periodBanner: { value: 'Showing latest available period: {period}' },
    monthStripLabel: { value: 'Select month' },
    previousYear: { value: 'Previous year' },
    nextYear: { value: 'Next year' },
  }),
  useLocale: () => ({ locale: 'en' }),
}));

vi.mock('@/app/lib/dashboard-effective-window', () => ({
  resolveDashboardEffectivePeriod: () => effectivePeriod.current,
}));


describe('DashboardPage', () => {
  beforeEach(() => {
    replace.mockClear();
    searchParams.current = new URLSearchParams();
    effectivePeriod.current = null;
    savedLayout.current = null;
    payPeriods.context = undefined;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps the skeleton until the saved arrangement is known, not the default one first', () => {
    savedLayout.current = undefined;
    const { rerender } = render(<DashboardPage />);

    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.queryByText('Overview tab')).not.toBeInTheDocument();

    savedLayout.current = { overviewRows: [['net-worth']] };
    rerender(<DashboardPage />);

    expect(screen.getByText('Overview tab')).toBeInTheDocument();
  });

  it('is the Overview alone, with no tabs to switch', () => {
    render(<DashboardPage />);

    expect(screen.getByText('Overview tab')).toBeInTheDocument();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
  });

  it('opens the Overview from an old link to a tab that is gone', () => {
    searchParams.current = new URLSearchParams('tab=trends');
    render(<DashboardPage />);

    expect(screen.getByText('Overview tab')).toBeInTheDocument();
  });

  it('writes the picked month to the URL without scrolling, keeping the rest', () => {
    searchParams.current = new URLSearchParams('cf=5y');
    render(<DashboardPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Jan' }));

    const year = new Date().getFullYear();
    expect(replace).toHaveBeenCalledWith(`/dashboard?cf=5y&month=${year}-01`, {
      scroll: false,
    });
  });

  it('highlights the month from the URL', () => {
    searchParams.current = new URLSearchParams('month=2025-03');
    render(<DashboardPage />);

    expect(screen.getByRole('button', { name: 'Mar' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('2025')).toBeInTheDocument();
  });

  it('shows the effective period banner under the month strip', () => {
    effectivePeriod.current = '2025-05-01 - 2025-05-31';
    render(<DashboardPage />);

    expect(
      screen.getByText('Showing latest available period: 2025-05-01 - 2025-05-31'),
    ).toBeInTheDocument();
  });

  describe('month strip around the current period', () => {
    // Today 23 December 2026, months from the 20th: the current period is
    // 20 Dec 2026 – 19 Jan 2027, named January 2027.
    const startingOn20th = () => {
      vi.useFakeTimers({ now: new Date(2026, 11, 23, 12), toFake: ['Date'] });
      payPeriods.context = { monthStart: { kind: 'day', day: 20 } };
    };

    it("keeps the current period's chip open and the later ones shut", () => {
      startingOn20th();
      render(<DashboardPage />);

      expect(screen.getByText('2027')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Jan' })).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByRole('button', { name: 'Jan' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Feb' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Next year' })).toBeDisabled();
    });

    it('gets back from December to the current period with "Next year"', () => {
      startingOn20th();
      searchParams.current = new URLSearchParams('month=2026-12');
      render(<DashboardPage />);

      const nextYear = screen.getByRole('button', { name: 'Next year' });
      expect(nextYear).toBeEnabled();
      fireEvent.click(nextYear);

      expect(replace).toHaveBeenCalledWith('/dashboard?month=2027-01', { scroll: false });
    });

    it('shuts the next calendar month when months start on the 1st', () => {
      vi.useFakeTimers({ now: new Date(2026, 11, 23, 12), toFake: ['Date'] });
      render(<DashboardPage />);

      expect(screen.getByText('2026')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Dec' })).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByRole('button', { name: 'Dec' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Next year' })).toBeDisabled();
    });
  });
});
