// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Insight } from '@/app/hooks/useInsights';
import AdvicePage from './page';

const insight = (overrides: Partial<Insight>): Insight => ({
  id: 'i',
  type: 'stoic.plan',
  category: 'stoic',
  severity: 'info',
  title: 'Title',
  message: 'Message',
  messageKey: null,
  messageParams: null,
  data: null,
  createdAt: new Date(Date.now() - 2 * 86_400_000).toISOString(),
  ...overrides,
});

const dismiss = vi.fn();
const items = [
  insight({
    id: 'savings',
    type: 'trend.savings_rate',
    messageKey: 'trend.savings_rate_up',
    title: 'Savings rate is up',
  }),
  insight({ id: 'unused', data: { priority: 20 }, title: 'A budget has gone unused' }),
  insight({ id: 'shortfall', data: { priority: 100 }, title: 'The balance goes below zero' }),
  insight({ id: 'goal', type: 'stoic.goal', data: { priority: 85 }, title: 'A goal does not fit' }),
  insight({
    id: 'risk',
    type: 'pattern.risky_allocation',
    severity: 'warn',
    title: 'Too much depends on fortune',
  }),
  insight({
    id: 'keep',
    type: 'stoic.reflection',
    data: { author: 'Seneca', work: 'Moral Letters to Lucilius, Letter 1' },
    title: 'Keep your part first',
  }),
  insight({ id: 'past', data: { month: '2026-01' }, title: 'About a past month' }),
];

const loading = vi.hoisted(() => ({ pending: false }));
/** The insights shown, when a test replaces the list above. */
const shown = vi.hoisted(() => ({ items: null as Insight[] | null }));
/** The workspace's month rule: the calendar month unless a test sets one. */
const payPeriods = vi.hoisted(() => ({
  context: undefined as { monthStart: { kind: 'day'; day: number } } | undefined,
}));
vi.mock('@/app/hooks/usePayPeriods', () => ({ usePayPeriods: () => payPeriods }));
const refresh = vi.hoisted(() => ({ mutate: vi.fn(), workspaceId: 'ws-1' as string | null }));

vi.mock('@/app/hooks/useInsights', () => ({
  useInsights: () => ({ items: shown.items ?? items, isPending: loading.pending, dismiss }),
  useRefreshInsights: () => ({ mutate: refresh.mutate }),
}));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => refresh.workspaceId }));
// The quote of the day, picked for one of the lines; null when there is none.
const daily = vi.hoisted(() => ({
  quote: null as null | {
    date: string;
    quote: { id: string; text: string; author: string; source: string; sourceUrl: string };
    theme: string | null;
    reason: { insightId: string; type: string; title: string } | null;
    vote: null;
  },
  enabled: [] as boolean[],
}));
vi.mock('@/app/hooks/useDailyQuote', () => ({
  useDailyQuote: ({ enabled }: { enabled: boolean }) => {
    daily.enabled.push(enabled);
    return { quote: enabled ? daily.quote : null };
  },
  useQuoteVote: () => vi.fn(),
}));
const auth = vi.hoisted(() => ({
  user: { showDailyQuote: true } as { showDailyQuote?: boolean } | null,
}));
vi.mock('@/app/hooks/useAuth', () => ({ useAuth: () => auth }));
vi.mock('@/app/components/insights/insight-href', () => ({ insightHref: () => '/somewhere' }));
// The heading reads the whole sidebar config; it has tests of its own.
vi.mock('@/app/components/ui/page-title', () => ({ PageTitle: () => null }));
// Every dictionary entry renders as its own key.
vi.mock('@/app/i18n', () => ({
  useIntlayer: () =>
    new Proxy({}, { get: (_, key: string) => ({ value: key, toString: () => key }) }),
  useLocale: () => ({ locale: 'en' }),
}));

describe('AdvicePage', () => {
  it('asks for attention by importance, whatever the kind of advice', () => {
    const { container } = render(<AdvicePage />);

    const [attention, info] = screen.getAllByRole('heading').map(heading => heading.parentElement);
    expect(screen.getAllByRole('heading').map(heading => heading.textContent)).toEqual([
      'needsAttention',
      'forYourInfo',
    ]);
    const titles = (group: HTMLElement | null | undefined) =>
      within(group as HTMLElement)
        .getAllByRole('listitem')
        .map(row => row.querySelector('.MuiTypography-root')?.textContent);
    expect(titles(attention)).toEqual([
      'The balance goes below zero',
      'A goal does not fit',
      'Too much depends on fortune',
    ]);
    expect(titles(info)).toEqual(
      expect.arrayContaining(['A budget has gone unused', 'Savings rate is up']),
    );
    expect(container.querySelectorAll('.seneca-advice__dot')).toHaveLength(3);
  });

  it('credits a reflection with its Stoic source', () => {
    render(<AdvicePage />);
    expect(screen.getByText('— Seneca, Moral Letters to Lucilius, Letter 1')).toBeTruthy();
  });

  it('says which month it judged when it is not the running one', () => {
    render(<AdvicePage />);
    const row = screen.getByText('About a past month').closest('li') as HTMLElement;
    expect(within(row).getByText(/January 2026 · 2 days ago/)).toBeTruthy();
    const current = screen.getByText('A budget has gone unused').closest('li') as HTMLElement;
    expect(within(current).getByText('2 days ago')).toBeTruthy();
  });

  describe('the judged month when months start on the 20th', () => {
    afterEach(() => {
      vi.useRealTimers();
      shown.items = null;
      payPeriods.context = undefined;
    });

    it('measures a savings rate by the workspace month and Stoic advice by the calendar', () => {
      // Today 23 December 2026: the running workspace month is January 2027
      // (20 Dec – 19 Jan); the savings rate judged December's, 20 Nov – 19 Dec, now over.
      vi.useFakeTimers({ now: new Date(2026, 11, 23, 12), toFake: ['Date'] });
      payPeriods.context = { monthStart: { kind: 'day', day: 20 } };
      shown.items = [
        insight({ id: 'rate', type: 'trend.savings_rate', data: { month: '2026-12' }, title: 'Savings rate is down' }),
        insight({ id: 'plan', type: 'stoic.plan', data: { month: '2026-12' }, title: 'Within the plan' }),
        insight({ id: 'rising', type: 'trend.spending_up', data: { month: '2027-01' }, title: 'Groceries are rising' }),
      ];
      render(<AdvicePage />);

      const row = (title: string) => screen.getByText(title).closest('li') as HTMLElement;
      expect(within(row('Savings rate is down')).getByText(/December 2026 · /)).toBeTruthy();
      expect(within(row('Within the plan')).queryByText(/December 2026/)).toBeNull();
      expect(within(row('Groceries are rising')).queryByText(/January 2027/)).toBeNull();
    });
  });

  it('recomputes on open, but only once the workspace is known', () => {
    refresh.mutate.mockReset();
    refresh.workspaceId = null;
    const { rerender } = render(<AdvicePage />);
    // Without a workspace the server answers 403 (a fresh browser's first load).
    expect(refresh.mutate).not.toHaveBeenCalled();

    refresh.workspaceId = 'ws-1';
    rerender(<AdvicePage />);
    expect(refresh.mutate).toHaveBeenCalledWith('en');
  });

  it('lets a line be dismissed', () => {
    render(<AdvicePage />);

    fireEvent.click(screen.getByRole('button', { name: 'dismiss: A goal does not fit' }));
    expect(dismiss).toHaveBeenCalledWith('goal');
  });

  describe('the quote of the day', () => {
    const quote = (insightId: string | null) => ({
      date: '2026-03-14',
      quote: {
        id: 'seneca-letter-2',
        text: 'It is not the man who has too little, but the man who craves more, that is poor.',
        author: 'Seneca',
        source: 'Moral Letters to Lucilius, Letter 2',
        sourceUrl: 'https://example.org/letter-2',
      },
      theme: 'temperance',
      reason: insightId ? { insightId, type: 'stoic.goal', title: 'A goal does not fit' } : null,
      vote: null,
    });

    it('sits under the advice it was picked for, and nowhere else', () => {
      daily.quote = quote('goal');
      render(<AdvicePage />);

      const figure = screen.getByRole('figure', { name: 'quoteLabel' });
      expect(figure.closest('li')).toBe(screen.getByText('A goal does not fit').closest('li'));
      expect(screen.getAllByRole('figure')).toHaveLength(1);
      expect(within(figure).getByText(daily.quote.quote.text)).toBeTruthy();
      // The thumbs are beside the quote, not inside the row's link.
      expect(within(figure).getByRole('button', { name: 'quoteMore' }).closest('a')).toBeNull();
      daily.quote = null;
    });

    it('stands above the list when its advice is not on it', () => {
      daily.quote = quote('dismissed-earlier');
      render(<AdvicePage />);

      const figure = screen.getByRole('figure', { name: 'quoteLabel' });
      expect(figure.closest('li')).toBeNull();
      daily.quote = null;
    });

    it('is not asked for when turned off in settings', () => {
      daily.quote = quote('goal');
      auth.user = { showDailyQuote: false };
      daily.enabled = [];
      render(<AdvicePage />);

      expect(screen.queryByRole('figure')).toBeNull();
      expect(daily.enabled).not.toContain(true);
      auth.user = { showDailyQuote: true };
      daily.quote = null;
    });

    it('waits for the list before standing above it, so it does not jump into its row', () => {
      daily.quote = quote('not-loaded-yet');
      loading.pending = true;
      render(<AdvicePage />);

      expect(screen.queryByRole('figure')).toBeNull();
      loading.pending = false;
      daily.quote = null;
    });

    it('is not asked for while the profile, and so the switch, is still loading', () => {
      daily.quote = quote('goal');
      auth.user = null;
      daily.enabled = [];
      render(<AdvicePage />);

      expect(screen.queryByRole('figure')).toBeNull();
      expect(daily.enabled).not.toContain(true);
      auth.user = { showDailyQuote: true };
      daily.quote = null;
    });
  });
});
