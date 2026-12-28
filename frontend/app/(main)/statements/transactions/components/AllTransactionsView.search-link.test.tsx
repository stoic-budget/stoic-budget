// @vitest-environment jsdom
import { act } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '@/app/test/query-wrapper';
import type { ListedRow, ListPeriod } from '../all-transactions';
import { AllTransactionsView } from './AllTransactionsView';

const search = vi.hoisted(() => ({ value: '' }));
const listedPeriods = vi.hoisted(() => [] as ListPeriod[]);
const titleSpan = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/statements/transactions',
  useSearchParams: () => new URLSearchParams(search.value),
}));
vi.mock('../use-all-transactions', () => ({
  PAGE_SIZE: 50,
  useAllTransactions: (period: ListPeriod) => {
    listedPeriods.push(period);
    return {
      isPending: false,
      isError: false,
      data: { data: [{ id: 'tx-found' }, { id: 'tx-other' }], total: 2 },
    };
  },
  useTransactionsOverview: () => ({
    isPending: false,
    data: { currency: 'EUR', months: [], categories: [] },
  }),
}));
// The table's own rows carry `data-attention` (AllTransactionsTable.test.tsx); here only the page's part.
vi.mock('./AllTransactionsTable', () => ({
  AllTransactionsTable: ({ rows }: { rows: ListedRow[] }) => (
    <table>
      <tbody>
        {rows.map(row => (
          <tr key={row.id} data-testid={row.id} data-attention={`transaction:${row.id}`}>
            <td>{row.id}</td>
          </tr>
        ))}
      </tbody>
    </table>
  ),
}));
vi.mock('@/app/lib/query-fn-schema', () => ({ apiQueryDecoded: () => Promise.resolve([]) }));
vi.mock('@/app/(main)/budgets/hooks/useBudgetsPage', () => ({ fetchBudgets: async () => [] }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/hooks/usePayPeriods', () => ({ usePayPeriods: () => ({ context: undefined }) }));
vi.mock('@/app/components/transactions/hooks/useWorkspaceMembers', () => ({ useWorkspaceMembers: () => [] }));
vi.mock('@/app/hooks/useTags', () => ({ useTags: () => ({ data: [] }) }));
vi.mock('@/app/contexts/WorkspaceContext', () => ({
  useWorkspace: () => ({ currentWorkspace: { currency: 'EUR' } }),
}));
vi.mock('@/app/components/transactions/DetailsDrawer', () => ({ default: () => null }));
vi.mock('./OverviewPies', () => ({ OverviewPies: () => null }));
vi.mock('../../components/TransactionsPageTitle', () => ({
  TransactionsPageTitle: ({ span }: { span: unknown }) => {
    titleSpan(span);
    return null;
  },
}));

/** What a search hit opens (see backend `transaction-search.ts`). */
const HIT = 'day=2026-09-01&q=Example+Cafe&focus=transaction:tx-found';

describe('All transactions opened from a search hit', () => {
  beforeEach(() => {
    listedPeriods.length = 0;
    titleSpan.mockReset();
    Element.prototype.scrollIntoView = vi.fn();
    search.value = HIT;
  });

  it('lists that one day and says so in the heading', () => {
    renderWithQuery(<AllTransactionsView />);

    expect(listedPeriods.at(-1)).toEqual({ kind: 'day', day: '2026-09-01' });
    expect(titleSpan).toHaveBeenLastCalledWith({ kind: 'on', date: new Date('2026-09-01T00:00:00') });
  });

  it('rings the found row, and no other', async () => {
    const view = renderWithQuery(<AllTransactionsView />);
    await act(async () => {});

    expect(view.getByTestId('tx-found').classList.contains('seneca-attention')).toBe(true);
    expect(view.getByTestId('tx-other').classList.contains('seneca-attention')).toBe(false);
  });
});
