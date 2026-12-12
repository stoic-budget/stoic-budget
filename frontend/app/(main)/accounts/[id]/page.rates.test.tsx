// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { expectRateLink } from '@/app/test/rate-link';
import AccountPage from './page';

vi.mock('next/navigation', () => ({
  useParams: () => ({ id: 'w-1' }),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('../hooks/useAccounts', () => ({
  accountToForm: vi.fn(),
  useAccountMutations: () => ({}),
  useAccount: () => ({
    account: {
      id: 'w-1',
      name: 'Everyday',
      type: 'checking',
      currency: 'EUR',
      balance: null,
      unconvertedCurrencies: ['XTS'],
      isActive: true,
    },
    series: [],
    statements: [],
    transactions: [],
    isPending: false,
    error: null,
  }),
}));
vi.mock('../components/use-account-labels', () => ({
  useAccountLabels: () => ({ types: {} }),
}));
vi.mock('../components/AccountCoverageCard', () => ({ AccountCoverageCard: () => null }));
vi.mock('../components/AccountCreditLimit', () => ({ AccountCreditLimit: () => null }));
vi.mock('../components/AccountReconciliation', () => ({
  AccountBalanceCheckNote: () => null,
  AccountReconciliation: () => null,
}));
vi.mock('../components/AccountStatementsCard', () => ({ AccountStatementsCard: () => null }));
vi.mock('../components/AccountTransactionsCard', () => ({ AccountTransactionsCard: () => null }));
vi.mock('../components/BalanceCheckDialog', () => ({ BalanceCheckDialog: () => null }));
vi.mock('../components/loan/LoanSection', () => ({ LoanSection: () => null }));
vi.mock('@/app/components/versions/ReadOnlyHint', () => ({ ReadOnlyHint: () => null }));
vi.mock('@/app/components/ui/breadcrumbs', () => ({ Breadcrumbs: () => null }));

describe('AccountPage and a missing rate', () => {
  it('offers to set the rate the balance lacks', () => {
    render(<AccountPage />);

    expectRateLink();
  });
});
