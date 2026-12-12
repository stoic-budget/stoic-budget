// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { transactionItem } from '@/app/test/fixtures/contracts';
import { tokenColor } from '@/app/test/theme-tokens';
import { AccountTransactionsCard } from './AccountTransactionsCard';

let workspaceCurrency = 'USD';
vi.mock('@/app/contexts/WorkspaceContext', async importOriginal => ({
  ...(await importOriginal<typeof import('@/app/contexts/WorkspaceContext')>()),
  useWorkspace: () => ({ currentWorkspace: { id: 'workspace-1', currency: workspaceCurrency } }),
}));

const payee = 'ACME Store - Wireless Buds';
/** A row as the account page's list answers it: with the balance after it. */
const pageRow = (id: string, counterpartyName: string, isPending: boolean, runningBalance: string | null) => ({
  ...transactionItem({ id, counterpartyName, isPending }),
  reimbursementOf: null,
  runningBalance,
  transferPairWallet: null,
});

describe('AccountTransactionsCard', () => {
  beforeEach(() => {
    workspaceCurrency = 'USD';
  });

  it('marks a row the bank still holds as pending, with no balance after it', () => {
    render(
      <AccountTransactionsCard
        transactions={[
          pageRow('tx-booked', 'ACME Payroll', false, '3100.00'),
          pageRow('tx-pending', payee, true, null),
        ]}
        money={value => value.toFixed(2)}
      />,
    );

    expect(screen.getAllByText('Pending')).toHaveLength(1);
    expect(screen.getByText('Pending').closest('div')).toHaveTextContent(payee);
    expect(screen.getByText(payee)).toHaveStyle({ color: tokenColor('--text-muted') });
    expect(screen.getByText('ACME Payroll')).toHaveStyle({ color: tokenColor('--foreground') });
  });

  it('prints a row with no currency code in the workspace currency, not the app default', () => {
    workspaceCurrency = 'KWD';
    render(
      <AccountTransactionsCard
        transactions={[{ ...pageRow('tx-1', payee, false, null), currency: '', credit: '12.345', debit: null }]}
        money={value => value.toFixed(3)}
      />,
    );

    expect(screen.getByText(/12\.345/)).toHaveTextContent(/KWD|KD/);
  });
});
