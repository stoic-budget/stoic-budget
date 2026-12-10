import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AccountCardTab } from './AccountCardTab';

vi.mock('./PeriodPicker', () => ({ PeriodPicker: () => null }));
vi.mock('../hooks/useLedger', () => ({
  useAccountCard: () => ({
    isError: false,
    isPending: false,
    data: {
      baseCurrency: 'EUR',
      openingBalance: '0.00',
      closingBalance: '10.00',
      freshness: { upToDate: false, pendingTransactions: 1, failingTransactions: 1, missingRates: ['USD'] },
      lines: [],
      total: 0,
      page: 1,
      limit: 50,
      totalPages: 0,
    },
  }),
}));

describe('AccountCardTab', () => {
  it('names the currency whose rows the shown balance leaves out', () => {
    render(
      <AccountCardTab accounts={[]} systemNames={{}} accountId="acc-1" onChangeAccount={vi.fn()} />,
    );

    expect(screen.getAllByRole('alert').map(alert => alert.textContent).join(' ')).toContain('USD');
  });
});
