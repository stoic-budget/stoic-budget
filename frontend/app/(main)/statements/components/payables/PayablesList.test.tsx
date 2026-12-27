// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Payable } from '@/app/lib/payables-api';
import PayablesList from './PayablesList';

vi.mock('@/app/hooks/useIsMobile', () => ({ useIsMobile: () => false }));
// The picture tile fetches on its own and has its own tests.
vi.mock('@/app/components/item-images/ItemThumb', () => ({ ItemThumb: () => null }));
vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({
    notInAccount: { value: 'not in an account yet' },
    creditedInFull: { value: 'Credited in full' },
    owedBackOnRow: { value: '{amount} owed back' },
    title: { value: 'Tags' },
    skipThis: { value: 'Skip this payment' },
    moveThis: { value: 'Move this payment' },
    amountThis: { value: 'Change this payment amount' },
    stopRepeating: { value: 'Stop repeating' },
  }),
}));

const LABELS = {
  vendor: 'Customer',
  dueDate: 'Due date',
  amount: 'Amount',
  source: 'Source',
  status: 'Status',
  actions: 'Actions',
  markPaid: 'Mark received',
  edit: 'Edit',
  archive: 'Archive',
  delete: 'Delete',
  pageShown: 'Showing {from}–{to} of {count}',
  statusLabels: {
    to_pay: 'To receive',
    paid: 'Received',
    overdue: 'Overdue',
    partially_paid: 'Partially received',
    archived: 'Archived',
    skipped: 'Skipped',
  },
  sourceLabels: { manual: 'Manual', invoice: 'Invoice' },
  amountPaid: 'received',
};

function payable(overrides: Partial<Payable> & Pick<Payable, 'id' | 'vendor'>): Payable {
  return {
    amount: '100.00',
    paidAmount: '0.00',
    currency: 'USD',
    dueDate: '2099-01-01',
    status: 'to_pay',
    source: 'manual',
    ...overrides,
  } as Payable;
}

function renderList(items: Payable[], onEdit = vi.fn(), totalPages = 1) {
  render(
    <PayablesList
      items={items}
      labels={LABELS}
      emptyTitle="Nothing"
      emptyDescription="Nothing yet"
      pagination={{ page: 1, totalPages, totalItems: items.length, pageSize: 20, onPageChange: vi.fn() }}
      onEdit={onEdit}
      onMarkPaid={vi.fn()}
      onArchive={vi.fn()}
      onDelete={vi.fn()}
    />,
  );
  return { onEdit };
}

describe('PayablesList', () => {
  it('says how long an overdue one has waited, as a quiet status', () => {
    const due = new Date();
    due.setDate(due.getDate() - 21);
    const dueDate = `${due.getFullYear()}-${String(due.getMonth() + 1).padStart(2, '0')}-${String(due.getDate()).padStart(2, '0')}`;
    renderList([payable({ id: 'p-1', vendor: 'HoldYou', dueDate })]);

    const status = screen.getByText('Overdue');
    expect(status.className).toContain('seneca-payable-status--overdue');
    expect(screen.getByText(/21 days ago/)).toBeInTheDocument();
  });

  it('hides the source column while every row has the same one', () => {
    renderList([payable({ id: 'p-1', vendor: 'A' }), payable({ id: 'p-2', vendor: 'B' })]);
    expect(screen.queryByText('Source')).toBeNull();
  });

  it('shows the source column once sources differ', () => {
    renderList([
      payable({ id: 'p-1', vendor: 'A' }),
      payable({ id: 'p-2', vendor: 'B', source: 'invoice' }),
    ]);
    expect(screen.getByText('Source')).toBeInTheDocument();
  });

  it('puts the tags in a column of their own, not under the vendor', () => {
    const tag = { id: 't-1', name: 'Office rent', color: null };
    renderList([
      payable({ id: 'p-1', vendor: 'ACME Lettings', tags: [tag] }),
      payable({ id: 'p-2', vendor: 'B' }),
    ]);

    expect(screen.getByRole('columnheader', { name: 'Tags' })).toBeInTheDocument();
    const tagCell = screen.getByText(tag.name).closest('td');
    expect(tagCell).not.toBe(screen.getByText('ACME Lettings').closest('td'));
  });

  it('leaves the tags column out while no bill has a tag', () => {
    renderList([payable({ id: 'p-1', vendor: 'A' })]);
    expect(screen.queryByRole('columnheader', { name: 'Tags' })).toBeNull();
  });

  it('writes a received one once, without repeating its amount as received', () => {
    renderList([payable({ id: 'p-1', vendor: 'A', status: 'paid', paidAmount: '100.00', amount: '100.00' })]);
    expect(screen.queryByText(/received$/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mark received' })).toBeNull();
  });

  // A credit note after the full payment lowers the receivable below what came in (#1749).
  it('keeps the amount under its header and names what came in on a second line', () => {
    renderList([
      payable({
        id: 'p-1',
        vendor: 'ACME Store',
        status: 'paid',
        source: 'invoice',
        direction: 'receivable',
        amount: '492.00',
        paidAmount: '615.00',
      }),
    ]);

    const row = screen.getByText('ACME Store').closest('tr') as HTMLElement;
    expect(row.textContent).toContain('$492.00');
    expect(row.querySelector('.seneca-payable-list__amount-note')?.textContent).toBe(
      '$615.00 received · $123.00 owed back',
    );
  });

  it('adds no second line to a bill paid exactly, or set paid by hand', () => {
    renderList([
      payable({ id: 'p-1', vendor: 'ACME Store', status: 'paid', amount: '80.00', paidAmount: '80.00' }),
      payable({ id: 'p-2', vendor: 'Member One', status: 'paid', amount: '50.00', paidAmount: '0.00' }),
    ]);

    expect(document.querySelector('.seneca-payable-list__amount-note')).toBeNull();
  });

  it('says an invoice credited in full was credited, not received', () => {
    renderList([
      payable({
        id: 'p-1',
        vendor: 'ACME Store',
        status: 'paid',
        source: 'invoice',
        direction: 'receivable',
        amount: '0.00',
        paidAmount: '0.00',
        creditedInFull: true,
      }),
    ]);

    const row = screen.getByText('ACME Store').closest('tr') as HTMLElement;
    expect(row.querySelector('.seneca-payable-list__amount-note')?.textContent).toBe('Credited in full');
  });

  it('names what came in on an invoice paid and then credited in full', () => {
    renderList([
      payable({
        id: 'p-1',
        vendor: 'ACME Store',
        status: 'paid',
        source: 'invoice',
        direction: 'receivable',
        amount: '0.00',
        paidAmount: '100.00',
        creditedInFull: true,
      }),
    ]);

    const row = screen.getByText('ACME Store').closest('tr') as HTMLElement;
    expect(row.querySelector('.seneca-payable-list__amount-note')?.textContent).toBe(
      '$100.00 received · $100.00 owed back',
    );
    expect(row.textContent).not.toContain('Credited in full');
  });

  // Owed back = what came in less what the receivable now asks: the invoice page's figure.
  it.each([
    { amount: '0.00', paidAmount: '30.00', note: '$30.00 received · $30.00 owed back' },
    { amount: '50.00', paidAmount: '60.00', note: '$60.00 received · $10.00 owed back' },
  ])('names what is owed back to the client: $note', ({ amount, paidAmount, note }) => {
    renderList([
      payable({
        id: 'p-1',
        vendor: 'ACME Store',
        status: 'paid',
        source: 'invoice',
        direction: 'receivable',
        amount,
        paidAmount,
      }),
    ]);

    expect(document.querySelector('.seneca-payable-list__amount-note')?.textContent).toBe(note);
  });

  // A receivable raised by an invoice owes back what the invoice page says, whatever the
  // receivable was edited to: the server sends the invoice's figure (#1749).
  it.each([
    { amount: '200.00', paidAmount: '246.00', invoiceOwedBack: 0, note: '$246.00 received' },
    { amount: '190.00', paidAmount: '240.00', invoiceOwedBack: 44, note: '$240.00 received · $44.00 owed back' },
    { amount: '246.00', paidAmount: '246.00', invoiceOwedBack: 50, note: '$246.00 received · $50.00 owed back' },
  ])("owes back the invoice's own figure: $note", ({ amount, paidAmount, invoiceOwedBack, note }) => {
    renderList([
      payable({
        id: 'p-1',
        vendor: 'ACME Store',
        status: 'paid',
        source: 'invoice',
        direction: 'receivable',
        amount,
        paidAmount,
        invoiceOwedBack,
      }),
    ]);

    expect(document.querySelector('.seneca-payable-list__amount-note')?.textContent).toBe(note);
  });

  // Part paid: the row still asks for money, so it never promises any back on the same line.
  it('names no owed back on a part-paid row, whatever the invoice owes back', () => {
    renderList([
      payable({
        id: 'p-1',
        vendor: 'ACME Store',
        status: 'partially_paid',
        source: 'invoice',
        direction: 'receivable',
        amount: '290.00',
        paidAmount: '250.00',
        invoiceOwedBack: 10,
      }),
    ]);

    expect(document.querySelector('.seneca-payable-list__amount-note')?.textContent).toBe('$250.00 received');
  });

  it('owes nobody back on a bill paid above what it now asks', () => {
    renderList([
      payable({ id: 'p-1', vendor: 'ACME Store', status: 'paid', direction: 'payable', amount: '80.00', paidAmount: '100.00' }),
    ]);

    expect(document.querySelector('.seneca-payable-list__amount-note')?.textContent).toBe('$100.00 received');
  });

  it('claims no credit for a receivable set to zero by hand', () => {
    renderList([
      payable({
        id: 'p-1',
        vendor: 'Member One',
        status: 'paid',
        direction: 'receivable',
        amount: '0.00',
        paidAmount: '0.00',
      }),
    ]);

    expect(document.querySelector('.seneca-payable-list__amount-note')).toBeNull();
  });

  it('opens the bill from the row, and keeps edit in the menu', () => {
    const { onEdit } = renderList([payable({ id: 'p-1', vendor: 'HoldYou' })]);

    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'HoldYou' }));
    expect(onEdit).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Mark received' }));
    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  it('shows no pagination for a single page', () => {
    renderList([payable({ id: 'p-1', vendor: 'A' })]);
    expect(screen.queryByText(/Showing/)).toBeNull();
  });

  it('says a received one has no money in an account yet, until its bank row is linked', () => {
    renderList([
      payable({ id: 'p-1', vendor: 'Logika', status: 'paid', paidAmount: '410.00', unbookedAmount: '410.00' }),
      payable({ id: 'p-2', vendor: 'Booked', status: 'paid', paidAmount: '70.00', unbookedAmount: '0.00' }),
    ]);

    expect(screen.getAllByText(/not in an account yet/)).toHaveLength(1);
  });

  it('offers the one-occurrence actions on an open repeating bill only', () => {
    const onOccurrence = vi.fn();
    render(
      <PayablesList
        items={[
          payable({ id: 'p-1', vendor: 'ACME Rent', seriesId: 'p-1' }),
          payable({ id: 'p-2', vendor: 'ACME Repairs', seriesId: null }),
        ]}
        labels={LABELS}
        emptyTitle="Nothing"
        emptyDescription="Nothing yet"
        pagination={{ page: 1, totalPages: 1, totalItems: 2, pageSize: 20, onPageChange: vi.fn() }}
        onEdit={vi.fn()}
        onMarkPaid={vi.fn()}
        onArchive={vi.fn()}
        onDelete={vi.fn()}
        onOccurrence={onOccurrence}
      />,
    );
    const [repeating, oneOff] = screen.getAllByRole('button', { name: 'Actions' });
    fireEvent.click(oneOff);
    expect(screen.queryByText('Skip this payment')).toBeNull();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

    fireEvent.click(repeating);
    fireEvent.click(screen.getByText('Skip this payment'));
    expect(onOccurrence).toHaveBeenCalledWith(expect.objectContaining({ id: 'p-1' }), 'skip');
  });

  it('offers to stop the series on any occurrence while it repeats, paid ones too', () => {
    const onOccurrence = vi.fn();
    const rule = { frequency: 'monthly' as const, interval: 1, startDate: '2099-01-01' };
    const openMenuOf = (item: Payable) => {
      render(
        <PayablesList
          items={[item]}
          labels={LABELS}
          emptyTitle="Nothing"
          emptyDescription="Nothing yet"
          pagination={{ page: 1, totalPages: 1, totalItems: 1, pageSize: 20, onPageChange: vi.fn() }}
          onEdit={vi.fn()}
          onMarkPaid={vi.fn()}
          onArchive={vi.fn()}
          onDelete={vi.fn()}
          onOccurrence={onOccurrence}
        />,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Actions' }));
    };

    // Stopped already: nothing to stop, and its own actions are still there.
    openMenuOf(payable({ id: 'p-2', vendor: 'ACME Rent', seriesId: 'p-1', recurrence: null }));
    expect(screen.getByText('Skip this payment')).toBeInTheDocument();
    expect(screen.queryByText('Stop repeating')).toBeNull();
    cleanup();

    openMenuOf(
      payable({ id: 'p-1', vendor: 'ACME Rent', seriesId: 'p-1', status: 'paid', recurrence: rule }),
    );
    expect(screen.queryByText('Skip this payment')).toBeNull();
    fireEvent.click(screen.getByText('Stop repeating'));
    expect(onOccurrence).toHaveBeenCalledWith(expect.objectContaining({ id: 'p-1' }), 'stop');
  });

  it('says skipped, not archived, for an occurrence left out of its series', () => {
    renderList([
      payable({ id: 'p-1', vendor: 'ACME Rent', status: 'archived', skippedAt: '2026-05-01T08:00:00Z' }),
      payable({ id: 'p-2', vendor: 'ACME Old', status: 'archived', skippedAt: null }),
    ]);
    expect(screen.getByText('Skipped')).toBeInTheDocument();
    expect(screen.getByText('Archived')).toBeInTheDocument();
  });
});
