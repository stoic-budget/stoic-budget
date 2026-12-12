import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Transaction } from '../editHelpers';
import { EditTransactionsTable } from './EditTransactionsTable';

vi.mock('./TransactionRow', () => ({
  TransactionRow: ({ transaction }: { transaction: Transaction }) => (
    <tr data-testid="row">
      <td>{transaction.id}</td>
    </tr>
  ),
}));

const transactions = Array.from(
  { length: 1001 },
  (_, index) => ({ id: `tx-${index}` }) as Transaction,
);

describe('EditTransactionsTable with a very long statement', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('draws the first rows at once and the rest as the end comes near', () => {
    let reachEnd: () => void = () => {};
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
          reachEnd = () => callback([{ isIntersecting: true }]);
        }
        observe() {}
        disconnect() {}
      },
    );
    const view = render(
      <EditTransactionsTable
        transactions={transactions}
        selectedRows={new Set()}
        locale="en"
        formatNumber={() => ''}
        columns={{}}
        labels={{}}
        onSelectAll={vi.fn()}
        onRowSelect={vi.fn()}
        onCategoryClick={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

    expect(view.queryAllByTestId('row')).toHaveLength(200);
    for (let i = 0; i < 5; i += 1) act(() => reachEnd());
    expect(view.queryAllByTestId('row')).toHaveLength(1001);
  });
});
