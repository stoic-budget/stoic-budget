// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { transactionItem } from '@/app/test/fixtures/contracts';
import { renderWithQuery } from '@/app/test/query-wrapper';
import type { ListedRow } from '../all-transactions';
import { AllTransactionsTable } from './AllTransactionsTable';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
// The bulk bar's tag and comment actions read the user and the workspace.
vi.mock('@/app/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'user-1' } }) }));
vi.mock('@/app/contexts/WorkspaceContext', () => ({
  useWorkspace: () => ({ currentWorkspace: { id: 'w1' } }),
}));
// The row menu offers Duplicate, which reads the workspace.
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/components/item-images/ItemImageBadge', () => ({
  ItemImageBadge: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@/app/(main)/statements/[id]/edit/StatementCategoryDrawer', () => ({
  default: () => null,
}));

const budgetName = 'Food budget';
/** A confirmed row in the budgeted category; the server counts it unless it is left out. */
const listed = (id: string, overrides: Partial<ListedRow> = {}): ListedRow => ({
  ...transactionItem({ id, categoryId: 'cat-food', isVerified: true }),
  reimbursementOf: null,
  countsInBudget: true,
  ...overrides,
});
const row = (id: string, excludedFromBudgets: boolean): ListedRow =>
  listed(id, { excludedFromBudgets, countsInBudget: !excludedFromBudgets });

function renderTable(onSetExcluded = vi.fn(), rows = [row('tx-counted', false), row('tx-left-out', true)]) {
  renderWithQuery(
    <AllTransactionsTable
      rows={rows}
      categories={[]}
      budgetByCategory={new Map([['cat-food', budgetName]])}
      selected={new Set(['tx-counted', 'tx-left-out'])}
      onToggle={vi.fn()}
      onToggleAll={vi.fn()}
      onSetCategory={vi.fn()}
      onSetExcluded={onSetExcluded}
      onBulkDone={vi.fn()}
      onOpen={vi.fn()}
    />,
  );
  return onSetExcluded;
}

describe('AllTransactionsTable budget exclusion', () => {
  it("names a left-out row's budget cell instead of its category's budget", () => {
    renderTable();

    expect(screen.getAllByText(budgetName)).toHaveLength(1);
    expect(screen.getByText('Not in budgets')).toBeInTheDocument();
  });

  it('leaves the ticked rows out of budgets', () => {
    const onSetExcluded = renderTable();

    fireEvent.click(screen.getByRole('button', { name: 'Leave out of budgets' }));

    expect(onSetExcluded).toHaveBeenCalledWith(['tx-counted', 'tx-left-out'], true);
  });

  it('counts the ticked rows in budgets again', () => {
    const onSetExcluded = renderTable();

    fireEvent.click(screen.getByRole('button', { name: 'Count in budgets' }));

    expect(onSetExcluded).toHaveBeenCalledWith(['tx-counted', 'tx-left-out'], false);
  });
});

describe('AllTransactionsTable pending rows', () => {
  const pendingRow = (id: string, isPending: boolean): ListedRow =>
    transactionItem({ id, counterpartyName: 'ACME Store - Wireless Buds', isPending }) as ListedRow;

  it('marks only the row the bank still holds, and dims it', () => {
    renderWithQuery(
      <AllTransactionsTable
        rows={[pendingRow('tx-booked', false), pendingRow('tx-pending', true)]}
        categories={[]}
        budgetByCategory={new Map()}
        selected={new Set()}
        onToggle={vi.fn()}
        onToggleAll={vi.fn()}
        onSetCategory={vi.fn()}
        onSetExcluded={vi.fn()}
        onBulkDone={vi.fn()}
        onOpen={vi.fn()}
      />,
    );

    const badges = screen.getAllByText('Pending');
    expect(badges).toHaveLength(1);
    expect(badges[0]).toHaveAttribute('title', expect.stringContaining('not booked it yet'));
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows.map(row => row.classList.contains('is-pending-row'))).toEqual([false, true]);
  });
});

describe('AllTransactionsTable rows waiting for review', () => {
  it('marks a row no figure counts yet as not confirmed', () => {
    renderWithQuery(
      <AllTransactionsTable
        rows={[
          transactionItem({ id: 'tx-waiting' }) as ListedRow,
          transactionItem({ id: 'tx-confirmed', isVerified: true }) as ListedRow,
        ]}
        categories={[]}
        budgetByCategory={new Map()}
        selected={new Set()}
        onToggle={vi.fn()}
        onToggleAll={vi.fn()}
        onSetCategory={vi.fn()}
        onSetExcluded={vi.fn()}
        onBulkDone={vi.fn()}
        onOpen={vi.fn()}
      />,
    );

    expect(screen.getAllByText('Not confirmed')).toHaveLength(1);
  });
});

describe('AllTransactionsTable budget column', () => {
  const budgetCell = (description: string) =>
    screen.getByRole('button', { name: description }).closest('tr')?.querySelector('[data-label="Budget"]');

  it('names the budget only for the rows it counts', () => {
    renderTable(vi.fn(), [
      listed('tx-expense', { paymentPurpose: 'ACME Store - Weekly shop' }),
      // An own-account transfer leg someone booked to the budgeted category: the budget leaves it out.
      listed('tx-transfer', {
        paymentPurpose: 'To savings',
        transferPairId: 'pair-1',
        transferPairKind: 'transfer',
        countsInBudget: false,
      }),
      listed('tx-adjustment', {
        paymentPurpose: 'Balance correction',
        transferPairId: 'pair-2',
        transferPairKind: 'adjustment',
        countsInBudget: false,
      }),
      listed('tx-salary', {
        paymentPurpose: 'Monthly salary',
        transactionType: 'income',
        countsInBudget: false,
      }),
    ]);

    expect(budgetCell('ACME Store - Weekly shop')).toHaveTextContent(budgetName);
    expect(budgetCell('To savings')).toHaveTextContent('Not in budgets');
    expect(budgetCell('Balance correction')).toHaveTextContent('Not in budgets');
    expect(budgetCell('Monthly salary')).toHaveTextContent('Not in budgets');
    expect(screen.getAllByText(budgetName)).toHaveLength(1);
  });

  it('says nothing for a row that may count later, its badge tells why', () => {
    renderTable(vi.fn(), [
      listed('tx-waiting', {
        paymentPurpose: 'ACME Store - Waiting',
        isVerified: false,
        countsInBudget: false,
      }),
      listed('tx-held', {
        paymentPurpose: 'ACME Store - Held',
        isPending: true,
        countsInBudget: false,
      }),
    ]);

    expect(budgetCell('ACME Store - Waiting')).toHaveTextContent(/^$/);
    expect(budgetCell('ACME Store - Held')).toHaveTextContent(/^$/);
    expect(screen.queryByText(budgetName)).not.toBeInTheDocument();
  });
});
