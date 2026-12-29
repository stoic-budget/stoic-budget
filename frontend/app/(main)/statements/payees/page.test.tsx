// @vitest-environment jsdom
import { expectRateLink } from '@/app/test/rate-link';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PayeeDuplicateGroups, PayeesOverview } from '@/app/lib/contracts';
import { renderWithQuery } from '@/app/test/query-wrapper';
import { monthBounds, periodFromParams } from '../transactions/all-transactions';
import { filtersFromParams, filtersToQuery } from '../transactions/transaction-filters';
import PayeesPage from './page';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
const nav = vi.hoisted(() => ({ replace: vi.fn(), params: new URLSearchParams('month=2026-05') }));
/** The workspace's month rule: the calendar month unless a test sets one. */
const payPeriods = vi.hoisted(() => ({
  context: undefined as { monthStart: { kind: 'day'; day: number } } | undefined,
}));

vi.mock('@/app/lib/api', () => ({ default: api, apiBaseUrl: 'http://api.test' }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/hooks/usePayPeriods', () => ({ usePayPeriods: () => payPeriods }));
vi.mock('@/app/components/ui/page-title', () => ({
  PageTitle: ({ summary }: { summary?: string }) => <h1>Payees {summary}</h1>,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
  usePathname: () => '/statements/payees',
  useSearchParams: () => nav.params,
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children?: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock('@/app/components/ui/drawer-shell', () => ({
  DrawerShell: ({ isOpen, children }: { isOpen: boolean; children: React.ReactNode }) =>
    isOpen ? <div role="dialog">{children}</div> : null,
}));
vi.mock('@/app/i18n', async () => {
  const { autoDictionary, value } = await import(
    '@/app/components/dashboard/__tests__/intlayer-mock'
  );
  return {
    useLocale: () => ({ locale: 'en' }),
    useIntlayer: () =>
      autoDictionary({
        spentTab: value('Spent'),
        receivedTab: value('Received'),
        total: value('Total: {{amount}}'),
        payeeCount: value('Payees: {{count}}'),
        duplicatesTitle: value('Payees that look alike: {{count}}'),
        duplicatesAction: value('Review'),
        mergeGroup: value('Merge'),
        columnPayee: value('Payee'),
        noPayee: value('No payee'),
      }),
  };
});

const store = 'ACME Store';
const bakery = 'Example Bakery';

const overview: PayeesOverview = {
  currency: 'EUR',
  rows: [
    { id: 'p-store', name: store, mode: 'auto', category: { id: 'c-1', name: 'Groceries' }, vendorDomain: null, logoUrl: null, website: null, count: 2, amount: 50, lastSeen: '2026-05-10' },
    { id: 'p-bakery', name: bakery, mode: 'auto', category: null, vendorDomain: null, logoUrl: null, website: null, count: 1, amount: 5, lastSeen: '2026-05-09' },
  ],
  totalPayees: 2,
  withoutPayee: null,
  othersPrivate: null,
  totalAmount: 55,
  months: [{ month: '2026-05', count: 3 }],
  missingRates: [],
};
const duplicates: PayeeDuplicateGroups = [
  {
    payees: [
      { id: 'p-bakery', name: bakery, count: 3, logoUrl: null, website: null },
      { id: 'p-bakery-gmbh', name: 'Example Bakery GmbH', count: 1, logoUrl: null, website: null },
    ],
  },
];

describe('PayeesPage', () => {
  beforeEach(() => {
    api.get.mockReset().mockImplementation((url: string) =>
      Promise.resolve({ data: url === '/payees/overview' ? overview : duplicates }),
    );
    api.post.mockReset().mockResolvedValue({ data: {} });
    nav.replace.mockReset();
    nav.params = new URLSearchParams('month=2026-05');
    payPeriods.context = undefined;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    // Today 23 December 2026. Months from the 20th: 20 Dec – 19 Jan, named January 2027.
    [20, '2027-01'],
    // Months from the 1st: the calendar month, as before.
    [1, '2026-12'],
  ])('opens, with months from day %i, on the period today falls in (%s)', async (day, month) => {
    vi.useFakeTimers({ now: new Date(2026, 11, 23, 12), toFake: ['Date'] });
    nav.params = new URLSearchParams('');
    payPeriods.context = day === 1 ? undefined : { monthStart: { kind: 'day', day } };
    renderWithQuery(<PayeesPage />);

    // The first test of the file pays for warming up MUI: more than findBy's default second under load.
    await screen.findByRole('link', { name: store }, { timeout: 5000 });
    expect(api.get).toHaveBeenCalledWith(
      '/payees/overview',
      expect.objectContaining({ params: expect.objectContaining({ month }) }),
    );
  });

  it("names the period's days when months start on the 20th", async () => {
    // Today 23 December 2026: the current period is 20 Dec – 19 Jan, named January 2027.
    vi.useFakeTimers({ now: new Date(2026, 11, 23, 12), toFake: ['Date'] });
    nav.params = new URLSearchParams('');
    payPeriods.context = { monthStart: { kind: 'day', day: 20 } };
    renderWithQuery(<PayeesPage />);

    await screen.findByRole('link', { name: store }, { timeout: 5000 });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(
      /^Payees Spent · Dec 20, 2026\s*–\s*Jan 19, 2027$/,
    );
    expect(screen.getByRole('heading', { level: 2, name: /Dec 20, 2026\s*–\s*Jan 19, 2027/ })).toBeInTheDocument();
  });

  it('names a calendar month by its name when months start on the 1st', async () => {
    renderWithQuery(<PayeesPage />);

    await screen.findByRole('link', { name: store });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Payees Spent · May 2026');
  });

  it('lists who was paid in the month, biggest first, each opening its card', async () => {
    renderWithQuery(<PayeesPage />);

    const storeLink = await screen.findByRole('link', { name: store });
    expect(storeLink).toHaveAttribute('href', '/statements/payees/p-store');
    expect(screen.getByText(/Payees: 2/)).toHaveTextContent('Total: €55.00 · Payees: 2');
    const firstRow = screen.getAllByRole('row')[1];
    expect(within(firstRow).getByText('€50.00')).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith(
      '/payees/overview',
      expect.objectContaining({ params: expect.objectContaining({ month: '2026-05', direction: 'expense' }) }),
    );
  });

  it("marks a payee by its own website when it has one", async () => {
    const domain = 'acme-store.example';
    api.get.mockImplementation((url: string) =>
      Promise.resolve({
        data:
          url === '/payees/overview'
            ? { ...overview, rows: overview.rows.map(row => (row.name === store ? { ...row, vendorDomain: domain } : row)) }
            : duplicates,
      }),
    );
    renderWithQuery(<PayeesPage />);

    await screen.findByRole('link', { name: store });
    await waitFor(() =>
      expect(document.querySelector(`img[src*="/vendor-icons/${domain}"]`)).not.toBeNull(),
    );
  });

  it('offers to set the rate a total lacks', async () => {
    api.get.mockImplementation((url: string) =>
      Promise.resolve({
        data:
          url === '/payees/overview'
            ? { ...overview, totalAmount: null, missingRates: ['XTS'] }
            : duplicates,
      }),
    );
    renderWithQuery(<PayeesPage />);

    await screen.findByText(bakery);
    expectRateLink();
  });

  /** The page as the API answers it with these fields. */
  const answer = (fields: Partial<PayeesOverview>) =>
    api.get.mockImplementation((url: string) =>
      Promise.resolve({ data: url === '/payees/overview' ? { ...overview, ...fields } : duplicates }),
    );
  const withoutPayee = { count: 3, amount: 45, lastSeen: '2026-05-12' };
  const behindIt = '/statements/transactions?month=2026-05&noPayee=1&side=expense';
  /** What the transactions page asks the API for when it opens on `href`. */
  const opens = (href: string) => {
    const params = new URLSearchParams(href.split('?')[1]);
    const period = periodFromParams(params);
    return {
      ...(period.kind === 'month' ? monthBounds(period.month) : {}),
      ...filtersToQuery(filtersFromParams(params)),
    };
  };

  it('closes the list with the money that names nobody, opening its transactions', async () => {
    answer({ withoutPayee, totalAmount: 100 });
    renderWithQuery(<PayeesPage />);

    const link = await screen.findByRole('link', { name: 'No payee' });
    expect(link).toHaveAttribute('href', behindIt);
    const last = screen.getAllByRole('row').at(-1) as HTMLElement;
    expect(within(last).getByText('€45.00')).toBeInTheDocument();
    expect(within(last).getByText('3')).toBeInTheDocument();
    expect(screen.getByText(/Payees: 2/)).toHaveTextContent('Total: €100.00 · Payees: 2');
  });

  it('shows that line on the last page only', async () => {
    answer({ withoutPayee, totalPayees: 51 });
    renderWithQuery(<PayeesPage />);

    await screen.findByRole('link', { name: store });
    expect(screen.queryByRole('link', { name: 'No payee' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /page 2/i }));
    expect(await screen.findByRole('link', { name: 'No payee' })).toBeInTheDocument();
  });

  it('shows it, not an empty page, when nobody was named', async () => {
    answer({ rows: [], totalPayees: 0, withoutPayee: { ...withoutPayee, amount: null }, totalAmount: null });
    renderWithQuery(<PayeesPage />);

    const last = (await screen.findByRole('link', { name: 'No payee' })).closest('tr') as HTMLElement;
    expect(within(last).getAllByText('—')).toHaveLength(2);
  });

  it('opens the transactions of all time from all time', async () => {
    nav.params = new URLSearchParams('all=1');
    answer({ withoutPayee });
    renderWithQuery(<PayeesPage />);

    expect(await screen.findByRole('link', { name: 'No payee' })).toHaveAttribute(
      'href',
      '/statements/transactions?all=1&noPayee=1&side=expense',
    );
  });

  it.each([
    ['month=2026-05', 'expense'],
    ['month=2026-05&direction=income', 'income'],
  ] as const)('opens, from %s, on the rows without a payee of that side and month', async (query, side) => {
    nav.params = new URLSearchParams(query);
    answer({ withoutPayee });
    renderWithQuery(<PayeesPage />);

    const href = (await screen.findByRole('link', { name: 'No payee' })).getAttribute('href') ?? '';
    expect(opens(href)).toEqual({
      ...filtersToQuery(filtersFromParams(new URLSearchParams())),
      from: '2026-05-01',
      to: '2026-05-31',
      noPayee: true,
      side,
    });
  });

  it('keeps the lines that close the list off the next page while it loads', async () => {
    const othersPrivate = { count: 2, amount: 95, lastSeen: '2026-05-11' };
    api.get.mockImplementation((url: string, config?: { params?: { page?: number } }) => {
      if (url !== '/payees/overview') return Promise.resolve({ data: duplicates });
      // Page 1 answers; page 2 is still on its way.
      return config?.params?.page === 2
        ? new Promise(() => undefined)
        : Promise.resolve({ data: { ...overview, totalPayees: 51, withoutPayee, othersPrivate } });
    });
    renderWithQuery(<PayeesPage />);

    await screen.findByRole('link', { name: store });
    fireEvent.click(screen.getByRole('button', { name: /page 2/i }));
    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith(
        '/payees/overview',
        expect.objectContaining({ params: expect.objectContaining({ page: 2 }) }),
      ),
    );
    expect(screen.queryByRole('link', { name: 'No payee' })).toBeNull();
    expect(screen.queryByText('€95.00')).toBeNull();
  });

  it('says nothing of an empty period while the next view loads', async () => {
    api.get.mockImplementation((url: string, config?: { params?: { search?: string } }) => {
      if (url !== '/payees/overview') return Promise.resolve({ data: duplicates });
      // The month answers with its line only; the search is still on its way.
      return config?.params?.search
        ? new Promise(() => undefined)
        : Promise.resolve({ data: { ...overview, rows: [], totalPayees: 0, withoutPayee } });
    });
    renderWithQuery(<PayeesPage />);

    await screen.findByRole('link', { name: 'No payee' });
    fireEvent.change(screen.getByRole('textbox', { name: 'searchPlaceholder' }), {
      target: { value: 'ACME' },
    });
    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith(
        '/payees/overview',
        expect.objectContaining({ params: expect.objectContaining({ search: 'ACME' }) }),
      ),
    );
    expect(screen.queryByText('empty')).toBeNull();
  });

  it("counts another member's private money on a line of its own, opening nothing", async () => {
    answer({ rows: [], totalPayees: 0, othersPrivate: { count: 2, amount: 95, lastSeen: '2026-05-11' } });
    renderWithQuery(<PayeesPage />);

    const amount = await screen.findByText('€95.00');
    const row = amount.closest('tr') as HTMLElement;
    expect(within(row).queryByRole('link')).toBeNull();
    expect(within(row).getAllByText('—')).toHaveLength(2);
    expect(within(row).getByText('2')).toBeInTheDocument();
  });

  it('switches to money received through the address', async () => {
    renderWithQuery(<PayeesPage />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Received' }));
    expect(nav.replace).toHaveBeenCalledWith(
      '/statements/payees?month=2026-05&direction=income',
      { scroll: false },
    );
  });

  it('offers payees that look alike and merges a group into the name kept', async () => {
    renderWithQuery(<PayeesPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Review' }));
    expect(screen.getByText('Payees that look alike: 1')).toBeInTheDocument();

    const drawer = screen.getByRole('dialog');
    fireEvent.click(within(drawer).getByRole('button', { name: 'Merge' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/payees/p-bakery/merge', {
        sourceIds: ['p-bakery-gmbh'],
      }),
    );
  });
});
