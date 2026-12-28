// @vitest-environment jsdom
import { act, fireEvent, screen, within } from '@testing-library/react';
import { useSyncExternalStore } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '@/app/test/query-wrapper';
import { AllTransactionsView } from './AllTransactionsView';

const tagId = '4c1d9e2a-3b5f-4a6c-8d7e-9f0a1b2c3d4e';
const otherTagId = '7d8e9f0a-1b2c-4d3e-8f4a-5b6c7d8e9f0a';
const memberId = vi.hoisted(() => '2f3e4d5c-6b7a-4988-a7b6-c5d4e3f2a1b0');
const navigate = vi.hoisted(() => vi.fn());
const search = vi.hoisted(() => ({ value: '', listeners: new Set<() => void>() }));
const useAllTransactions = vi.hoisted(() => vi.fn());
const preference = vi.hoisted(() => vi.fn());
const apiPut = vi.hoisted(() => vi.fn());
const pies = vi.hoisted(() => ({ filtered: undefined as boolean | undefined }));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: navigate, push: navigate }),
  usePathname: () => '/statements/transactions',
  useSearchParams: () =>
    new URLSearchParams(
      useSyncExternalStore(
        listener => {
          search.listeners.add(listener);
          return () => search.listeners.delete(listener);
        },
        () => search.value,
      ),
    ),
}));
vi.mock('../use-all-transactions', () => ({
  PAGE_SIZE: 50,
  useAllTransactions,
  useTransactionsOverview: () => ({ isPending: false, data: { months: [], categories: [] } }),
}));
vi.mock('@/app/lib/api', () => ({ default: { put: apiPut } }));
vi.mock('@/app/lib/query-fn-schema', () => ({
  apiQueryDecoded: ({ url }: { url: string }) =>
    url === '/view-preferences/transactions'
      ? preference()
      : Promise.resolve(
          url === '/transactions/totals'
            ? { rows: 0, transfers: 0, unconfirmed: 0, excluded: 0, movedToOwn: [], currencies: [] }
            : [],
        ),
}));
vi.mock('@/app/(main)/budgets/hooks/useBudgetsPage', () => ({ fetchBudgets: async () => [] }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/hooks/usePayPeriods', () => ({ usePayPeriods: () => ({ context: undefined }) }));
vi.mock('@/app/components/transactions/hooks/useWorkspaceMembers', () => ({
  useWorkspaceMembers: () => [
    { memberId: memberId, label: 'Member One', isSelf: true },
    { memberId: '5b1c2d3e-4f5a-4b6c-8d7e-0a1b2c3d4e5f', label: 'Member Two', isSelf: false },
  ],
}));
vi.mock('@/app/hooks/useTags', () => ({
  useTags: () => ({
    data: [
      { id: tagId, name: 'Holiday', color: null, usageCount: 1 },
      { id: otherTagId, name: 'Garden', color: null, usageCount: 1 },
    ],
  }),
}));
vi.mock('@/app/contexts/WorkspaceContext', () => ({
  useWorkspace: () => ({ currentWorkspace: { currency: 'EUR' } }),
}));
vi.mock('@/app/components/transactions/DetailsDrawer', () => ({ default: () => null }));
vi.mock('./OverviewPies', () => ({
  OverviewPies: (props: { filtered?: boolean }) => {
    pies.filtered = props.filtered;
    return null;
  },
}));
vi.mock('../../components/TransactionsPageTitle', () => ({ TransactionsPageTitle: () => null }));

/** The query the page last put in the URL. */
const replaceState = vi.spyOn(window.history, 'replaceState');
const lastUrl = () =>
  new URLSearchParams(String(replaceState.mock.lastCall?.[2]).split('?')[1] ?? '');

describe('All transactions filters and the URL', () => {
  beforeEach(() => {
    navigate.mockReset();
    // As the app router does: the page reads the new address at once.
    replaceState.mockReset();
    replaceState.mockImplementation(() => {
      search.value = lastUrl().toString();
      for (const listener of search.listeners) {
        listener();
      }
    });
    useAllTransactions.mockReset();
    useAllTransactions.mockReturnValue({ isPending: false, isError: false, data: { data: [], total: 0 } });
    preference.mockReset();
    apiPut.mockReset();
    apiPut.mockResolvedValue({ data: {} });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('asks the list for the filters a link carries', () => {
    search.value = `month=2026-06&q=ACME&amountMin=5&tagIds=${tagId}&noPayee=1`;
    preference.mockReturnValue(new Promise(() => undefined));
    renderWithQuery(<AllTransactionsView />);

    expect(useAllTransactions).toHaveBeenLastCalledWith(
      { kind: 'month', month: '2026-06' },
      1,
      expect.objectContaining({ q: 'ACME', amountMin: 5, tagIds: [tagId], noPayee: true }),
    );
    expect(screen.getByRole('searchbox', { name: /Search payee/ })).toHaveProperty('value', 'ACME');
  });

  it('narrows to the side a link carries, shows it, and lets it go', () => {
    search.value = 'month=2026-06&noPayee=1&side=expense';
    preference.mockReturnValue(new Promise(() => undefined));
    renderWithQuery(<AllTransactionsView />);

    expect(useAllTransactions).toHaveBeenLastCalledWith(
      { kind: 'month', month: '2026-06' },
      1,
      expect.objectContaining({ noPayee: true, side: 'expense' }),
    );
    const chip = screen.getByRole('button', { name: 'Spent' });
    expect(chip).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/The Payees page counts payments only/)).toBeTruthy();
    fireEvent.click(chip);
    expect(Object.fromEntries(lastUrl())).toEqual({ month: '2026-06', noPayee: '1' });
  });

  it('tells the pies a filter is on, so they leave the income to the totals under the list', () => {
    preference.mockReturnValue(new Promise(() => undefined));
    search.value = 'month=2026-06&q=ACME';
    const { unmount } = renderWithQuery(<AllTransactionsView />);
    // The totals under the list count the filtered rows; the pie's income note would contradict them.
    expect(screen.getByText(/Rows:/)).toBeTruthy();
    expect(pies.filtered).toBe(true);
    unmount();

    search.value = 'month=2026-06';
    renderWithQuery(<AllTransactionsView />);
    expect(pies.filtered).toBe(false);
  });

  it('says nothing about Payees under a filter that names no side', () => {
    search.value = 'month=2026-06&noPayee=1';
    preference.mockReturnValue(new Promise(() => undefined));
    renderWithQuery(<AllTransactionsView />);

    expect(screen.getByText(/Rows:/)).toBeTruthy();
    expect(screen.queryByText(/The Payees page counts payments only/)).toBeNull();
  });

  it('asks the list for one account and one member, and shows the Whose picker', () => {
    const walletId = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
    search.value = `month=2026-06&walletId=${walletId}&owner=shared`;
    preference.mockReturnValue(new Promise(() => undefined));
    renderWithQuery(<AllTransactionsView />);

    expect(useAllTransactions).toHaveBeenLastCalledWith(
      { kind: 'month', month: '2026-06' },
      1,
      expect.objectContaining({ walletId, owner: 'shared' }),
    );
    expect(screen.getByRole('combobox', { name: 'Whose spending' })).toBeTruthy();
  });

  it('keeps the Account picker, with a way out, for an account the link names but we lack', () => {
    search.value = 'month=2026-06&walletId=9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
    preference.mockReturnValue(new Promise(() => undefined));
    renderWithQuery(<AllTransactionsView />);

    expect(screen.getByRole('combobox', { name: 'Account' })).toBeTruthy();
  });

  it('puts a toggled filter in the URL and keeps the rest', () => {
    search.value = 'month=2026-06&q=ACME';
    preference.mockReturnValue(new Promise(() => undefined));
    renderWithQuery(<AllTransactionsView />);

    fireEvent.click(screen.getByRole('button', { name: 'No tags' }));

    expect(Object.fromEntries(lastUrl())).toEqual({ month: '2026-06', q: 'ACME', untagged: '1' });
  });

  it('ticks each tag at once and keeps both, without asking the server for the page', () => {
    search.value = 'month=2026-06';
    preference.mockReturnValue(new Promise(() => undefined));
    renderWithQuery(<AllTransactionsView />);

    fireEvent.click(screen.getByRole('button', { name: 'Tags' }));
    const drawer = screen.getByRole('presentation');
    useAllTransactions.mockClear();
    for (const name of ['Holiday', 'Garden']) {
      fireEvent.click(within(drawer).getByRole('button', { name }));
      expect(within(drawer).getByRole('button', { name }).getAttribute('aria-pressed')).toBe(
        'true',
      );
    }

    expect(lastUrl().get('tagIds')).toBe(`${tagId},${otherTagId}`);
    // The tick is drawn with the old rows first; the new ones follow.
    const asked = useAllTransactions.mock.calls.map(([, , filters]) => filters.tagIds);
    expect(asked[0]).toEqual([]);
    expect(asked.at(-1)).toEqual([tagId, otherTagId]);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('commits the search once typing pauses', () => {
    vi.useFakeTimers();
    search.value = 'all=1';
    preference.mockReturnValue(new Promise(() => undefined));
    renderWithQuery(<AllTransactionsView />);

    const box = screen.getByRole('searchbox', { name: /Search payee/ });
    fireEvent.change(box, { target: { value: 'AC' } });
    fireEvent.change(box, { target: { value: 'ACME ' } });
    expect(replaceState).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(400);
    });

    expect(replaceState).toHaveBeenCalledTimes(1);
    expect(Object.fromEntries(lastUrl())).toEqual({ all: '1', q: 'ACME' });
  });

  it('clears every filter but the period', () => {
    search.value = `month=2026-06&q=ACME&tagIds=${tagId}&uncategorized=1&paymentType=card`;
    preference.mockReturnValue(new Promise(() => undefined));
    renderWithQuery(<AllTransactionsView />);

    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));

    expect(Object.fromEntries(lastUrl())).toEqual({ month: '2026-06' });
  });

  it('saves the filters as a view beside what the scope already stores, and applies it', async () => {
    search.value = 'month=2026-06&q=ACME&noPayee=1';
    preference.mockResolvedValue({ state: { owner: 'me' } });
    renderWithQuery(<AllTransactionsView />);

    fireEvent.click(await screen.findByRole('button', { name: 'Saved views' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'View name' }), {
      target: { value: 'Coffee' },
    });
    const save = screen.getByRole('button', { name: 'Save current filters' });
    await vi.waitFor(() => expect(save).toHaveProperty('disabled', false));
    fireEvent.click(save);

    await vi.waitFor(() =>
      expect(apiPut).toHaveBeenCalledWith('/view-preferences/transactions', {
        state: {
          owner: 'me',
          savedViews: [{ id: expect.any(String), name: 'Coffee', filters: 'q=ACME&noPayee=1' }],
        },
      }),
    );

    search.value = 'month=2026-06';
    fireEvent.click(await screen.findByRole('button', { name: 'Coffee' }));
    expect(Object.fromEntries(lastUrl())).toEqual({ month: '2026-06', q: 'ACME', noPayee: '1' });
  });

  it('keeps the views another tab saved since this one loaded', async () => {
    search.value = 'month=2026-06&q=ACME';
    const rent = { id: 'view-rent', name: 'Rent', filters: 'q=rent' };
    preference
      .mockResolvedValueOnce({ state: { owner: 'me' } })
      .mockResolvedValue({ state: { owner: 'me', savedViews: [rent] } });
    renderWithQuery(<AllTransactionsView />);

    fireEvent.click(await screen.findByRole('button', { name: 'Saved views' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'View name' }), {
      target: { value: 'Coffee' },
    });
    const save = screen.getByRole('button', { name: 'Save current filters' });
    await vi.waitFor(() => expect(save).toHaveProperty('disabled', false));
    fireEvent.click(save);

    await vi.waitFor(() =>
      expect(apiPut).toHaveBeenCalledWith('/view-preferences/transactions', {
        state: {
          owner: 'me',
          savedViews: [rent, { id: expect.any(String), name: 'Coffee', filters: 'q=ACME' }],
        },
      }),
    );
  });

  it('drops a search still being typed when Clear all replaces the filters', () => {
    vi.useFakeTimers();
    search.value = 'month=2026-06&noPayee=1';
    preference.mockReturnValue(new Promise(() => undefined));
    renderWithQuery(<AllTransactionsView />);

    fireEvent.change(screen.getByRole('searchbox', { name: /Search payee/ }), {
      target: { value: 'ACME' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(Object.fromEntries(lastUrl())).toEqual({ month: '2026-06' });
    expect(screen.getByRole('searchbox', { name: /Search payee/ })).toHaveProperty('value', '');
  });

  it('will not save a view when the stored ones failed to load, so none are overwritten', async () => {
    search.value = 'month=2026-06&q=ACME';
    preference.mockRejectedValue({ response: { status: 500 } });
    renderWithQuery(<AllTransactionsView />);

    fireEvent.click(await screen.findByRole('button', { name: 'Saved views' }));
    await screen.findByText(/Saved views could not be loaded/);
    fireEvent.change(screen.getByRole('textbox', { name: 'View name' }), {
      target: { value: 'Coffee' },
    });
    const save = screen.getByRole('button', { name: 'Save current filters' });
    expect(save).toHaveProperty('disabled', true);
    fireEvent.submit(save.closest('form') as HTMLFormElement);

    expect(apiPut).not.toHaveBeenCalled();
  });
});
