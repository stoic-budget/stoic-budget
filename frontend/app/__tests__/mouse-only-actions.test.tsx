/** Primary actions that were a click on a card or a table row: each has a real button now. */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { JournalTab } from '@/app/(main)/ledger/components/JournalTab';
import { ReportTemplateCard } from '@/app/(main)/reports/components/ReportTemplateCard';
import { PayeeGroupsTable } from '@/app/(main)/statements/[id]/edit/components/PayeeGroupsTable';
import { FileText } from '@/app/components/icons';

const entry = {
  id: 'entry-1',
  entryNo: 12,
  entryDate: '2026-03-04',
  memo: 'Office rent',
  source: 'manual',
  status: 'posted',
  reversalOfId: null,
  baseTotal: '100.00',
};
vi.mock('@/app/(main)/ledger/hooks/useLedger', () => ({
  useJournalEntries: () => ({
    data: { data: [entry], total: 1, totalPages: 1 },
    isPending: false,
    isError: false,
  }),
  useJournalEntry: () => ({ data: undefined, isPending: true }),
  useLedgerMutations: () => new Proxy({}, { get: () => ({ isPending: false }) }),
}));
vi.mock('@/app/components/mobile/quick-actions-store', () => ({ useQuickActions: () => {} }));

describe('actions reachable without a mouse', () => {
  it('chooses a report template', () => {
    const onSelect = vi.fn();
    const template = {
      id: 'pnl',
      name: 'Profit and loss',
      description: 'Income and spending',
      icon: FileText,
      category: 'financial' as const,
      formats: ['pdf' as const],
    };
    render(<ReportTemplateCard template={template} onSelect={onSelect} />);

    fireEvent.click(screen.getByRole('button', { name: /^Profit and loss/ }));

    expect(onSelect).toHaveBeenCalledExactlyOnceWith(template);
  });

  it('picks a payee’s rows', () => {
    const onPick = vi.fn();
    const group = {
      key: 'acme',
      name: 'ACME Store',
      rows: [],
      total: -10,
      totals: [{ currency: '', amount: -10 }],
      unfiled: 0,
      suggested: 0,
      category: null,
    };
    render(
      <PayeeGroupsTable
        groups={[group]}
        locale="en"
        formatNumber={String}
        labels={{
          payee: 'Payee',
          rows: 'Rows',
          amount: 'Amount',
          category: 'Category',
          mixed: 'Mixed',
          suggested: 'Suggested',
          noCategory: 'No category',
          assignCategory: 'Assign category',
        }}
        onPick={onPick}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'ACME Store' }));

    expect(onPick).toHaveBeenCalledExactlyOnceWith(group);
  });

  it('opens a journal entry', () => {
    render(<JournalTab baseCurrency="EUR" accounts={[]} systemNames={{}} canPost={false} />);
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /2026-03-04/ }));

    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
