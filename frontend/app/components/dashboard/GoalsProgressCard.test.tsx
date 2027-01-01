// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MonthGoal } from '@/app/(main)/goals/hooks/useMonthGoals';
import { renderWithQuery } from '@/app/test/query-wrapper';
import { GoalsProgressCard } from './GoalsProgressCard';
import { SectionSpanProvider } from './section-span';

const apiGet = vi.hoisted(() => vi.fn());

vi.mock('@/app/lib/api', () => ({
  default: { get: apiGet },
  apiBaseUrl: 'http://api.test/api/v1',
}));
vi.mock('@/app/contexts/WorkspaceContext', () => ({
  useWorkspace: () => ({ currentWorkspace: { id: 'ws-1' } }),
}));
vi.mock('@/app/i18n', async () => {
  const { autoDictionary, value } = await import('./__tests__/intlayer-mock');
  return {
    useIntlayer: (key: string) =>
      autoDictionary(
        key === 'goalsPage'
          ? {
              title: value('Savings goals'),
              remaining: value('to go'),
              reached: value('Reached'),
              completedOn: value('Completed {date}'),
              deadlineOn: value('Deadline: {date}'),
              deadlinePassed: value('Deadline passed: {date}'),
            }
          : {
              goalsViewAll: value('View all goals'),
              goalsSavedInMonth: value('saved this month'),
              goalsTakenOutInMonth: value('taken out this month'),
              goalsEmptyInMonth: value('No goal moved forward this month'),
            },
      ),
    useLocale: () => ({ locale: 'en' }),
  };
});
vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

function goal(overrides: Partial<MonthGoal> = {}): MonthGoal {
  return {
    id: 'goal-1',
    name: 'Studio camera',
    targetAmount: 2400,
    currency: 'EUR',
    targetDate: '2026-12-01',
    currentAmount: 2100,
    remaining: 300,
    percent: 87.5,
    isReached: false,
    completedAt: null,
    createdAt: '2026-01-10T09:00:00.000Z',
    cover: null,
    account: null,
    contributedInMonth: 450,
    ...overrides,
  };
}

/** `text.secondary` of MUI's default theme, which the tests render with. */
const GREY = 'rgba(0, 0, 0, 0.6)';

describe('GoalsProgressCard', () => {
  beforeEach(() => {
    apiGet.mockReset();
  });

  it('asks for the shown month and reports what each goal got in it', async () => {
    apiGet.mockResolvedValue({ data: [goal()] });

    renderWithQuery(<GoalsProgressCard month="2026-09" monthLabel="September 2026" />);

    await waitFor(() => expect(screen.getByText('Studio camera')).toBeInTheDocument());
    expect(apiGet).toHaveBeenCalledWith('/goals?month=2026-09', expect.anything());
    // The amount is an element of its own (privacy mode); the line is around it.
    expect(screen.getByText(/saved this month/).textContent).toMatch(/^\+€450 saved this month$/);
    expect(screen.getByRole('link', { name: /view all goals/i }).getAttribute('href')).toBe(
      '/goals',
    );
  });

  it('says a goal marked done in the month is completed, in place of its bar', async () => {
    const completedAt = '2026-09-18T10:00:00.000Z';
    apiGet.mockResolvedValue({ data: [goal({ completedAt, currentAmount: 0, percent: 0 })] });

    renderWithQuery(<GoalsProgressCard month="2026-09" monthLabel="September 2026" />);

    await waitFor(() => expect(screen.getByText('Studio camera')).toBeInTheDocument());
    expect(screen.getByText(/^Completed September 18, 2026$/)).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.queryByText(/to go/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Deadline/)).not.toBeInTheDocument();
    expect(screen.getByText(/saved this month/).textContent).toMatch(/€450 saved this month/);
  });

  it('prints no saved line under a done goal whose account was emptied for the purchase', async () => {
    const completedAt = '2026-09-18T10:00:00.000Z';
    apiGet.mockResolvedValue({ data: [goal({ completedAt, contributedInMonth: -1550 })] });

    renderWithQuery(<GoalsProgressCard month="2026-09" monthLabel="September 2026" />);

    await waitFor(() => expect(screen.getByText('Studio camera')).toBeInTheDocument());
    expect(screen.getByText(/^Completed September 18, 2026$/)).toBeInTheDocument();
    expect(screen.queryByText(/saved this month/)).not.toBeInTheDocument();
  });

  it('keeps the bar for a goal still open in the month', async () => {
    apiGet.mockResolvedValue({ data: [goal()] });

    renderWithQuery(<GoalsProgressCard month="2026-09" monthLabel="September 2026" />);

    await waitFor(() => expect(screen.getByText('Studio camera')).toBeInTheDocument());
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(screen.queryByText(/Completed/)).not.toBeInTheDocument();
    expect(screen.getByText(/^Deadline/)).toBeInTheDocument();
  });

  it('prints a dash, not 0, for what a goal got when that cannot be told', async () => {
    apiGet.mockResolvedValue({ data: [goal({ contributedInMonth: null })] });

    renderWithQuery(<GoalsProgressCard month="2026-09" monthLabel="September 2026" />);

    await waitFor(() => expect(screen.getByText('Studio camera')).toBeInTheDocument());
    expect(screen.getByText(/saved this month/).textContent).toMatch(/^—\s+saved this month/);
  });

  it('says money taken out of a goal as taken out, in grey, with no plus or minus', async () => {
    apiGet.mockResolvedValue({ data: [goal({ contributedInMonth: -150 })] });

    renderWithQuery(<GoalsProgressCard month="2026-09" monthLabel="September 2026" />);

    await waitFor(() => expect(screen.getByText('Studio camera')).toBeInTheDocument());
    const line = screen.getByText(/taken out this month/);
    expect(line.textContent).toMatch(/^€150\s+taken out this month$/);
    expect(screen.queryByText(/saved this month/)).not.toBeInTheDocument();
    expect(getComputedStyle(line).color).toBe(GREY);
  });

  it('shows a goal that moved nothing on balance as a bare zero, not +€0', async () => {
    apiGet.mockResolvedValue({ data: [goal({ contributedInMonth: 0 })] });

    renderWithQuery(<GoalsProgressCard month="2026-09" monthLabel="September 2026" />);

    await waitFor(() => expect(screen.getByText('Studio camera')).toBeInTheDocument());
    const line = screen.getByText(/saved this month/);
    expect(line.textContent).toMatch(/^€0\s+saved this month$/);
    expect(getComputedStyle(line).color).toBe(GREY);
  });

  it('shows an amount too small to print as a bare zero, not +¥0 or ¥0 taken out', async () => {
    apiGet.mockResolvedValue({
      data: [
        goal({ id: 'goal-1', currency: 'JPY', contributedInMonth: 0.3 }),
        goal({ id: 'goal-2', name: 'Desk lamp', currency: 'JPY', contributedInMonth: -0.3 }),
      ],
    });

    renderWithQuery(<GoalsProgressCard month="2026-09" monthLabel="September 2026" />);

    await waitFor(() => expect(screen.getByText('Desk lamp')).toBeInTheDocument());
    const lines = screen.getAllByText(/saved this month/);
    expect(lines.map(line => line.textContent)).toEqual(['¥0 saved this month', '¥0 saved this month']);
    expect(screen.queryByText(/taken out/)).not.toBeInTheDocument();
  });

  it.each([
    [6, 3],
    [12, 4],
  ])('at %i columns draws %i of four goals', async (span, shown) => {
    apiGet.mockResolvedValue({
      data: [1, 2, 3, 4].map(index => goal({ id: `goal-${index}`, name: `Goal ${index}` })),
    });

    renderWithQuery(
      <SectionSpanProvider value={span}>
        <GoalsProgressCard month="2026-09" monthLabel="September 2026" />
      </SectionSpanProvider>,
    );

    await waitFor(() => expect(screen.getAllByText(/^Goal \d$/)).toHaveLength(shown));
  });

  it('leaves the editing buttons to the goals page', async () => {
    apiGet.mockResolvedValue({ data: [goal()] });

    renderWithQuery(<GoalsProgressCard month="2026-09" monthLabel="September 2026" />);

    await waitFor(() => expect(screen.getByText('Studio camera')).toBeInTheDocument());
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('keeps the section on a month with no goal activity and says so', async () => {
    apiGet.mockResolvedValue({ data: [] });

    renderWithQuery(<GoalsProgressCard month="2026-09" monthLabel="September 2026" />);

    await waitFor(() =>
      expect(screen.getByText('No goal moved forward this month')).toBeInTheDocument(),
    );
    expect(screen.getByRole('link', { name: /view all goals/i })).toBeInTheDocument();
  });

  it('holds its place while the month is still loading, but never claims a quiet month', () => {
    apiGet.mockReturnValue(new Promise(() => {}));

    renderWithQuery(<GoalsProgressCard month="2026-09" monthLabel="September 2026" />);

    expect(screen.getByText('Savings goals')).toBeInTheDocument();
    expect(screen.queryByText('No goal moved forward this month')).not.toBeInTheDocument();
  });

  it('puts goals side by side with the row to itself, in one column at half width', async () => {
    apiGet.mockResolvedValue({ data: [goal()] });
    const card = <GoalsProgressCard month="2026-09" monthLabel="September 2026" />;

    const half = renderWithQuery(<SectionSpanProvider value={6}>{card}</SectionSpanProvider>);
    await screen.findByText('Studio camera');
    expect(getComputedStyle(screen.getByTestId('goals-list')).display).toBe('flex');
    half.unmount();

    renderWithQuery(<SectionSpanProvider value={12}>{card}</SectionSpanProvider>);
    await screen.findByText('Studio camera');
    expect(getComputedStyle(screen.getByTestId('goals-list')).display).toBe('grid');
  });
});
