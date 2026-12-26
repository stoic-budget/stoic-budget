// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

/** One invoice row as the list answers it; only what the Void rule reads changes per row. */
const row = (invoiceNumber: string, fields: Record<string, unknown>) => ({
  id: invoiceNumber,
  invoiceNumber,
  clientId: 'client-1',
  client: { id: 'client-1', name: 'ACME Store' },
  issueDate: '2026-11-01',
  dueDate: '2026-11-15',
  currency: 'EUR',
  total: '100.00',
  amountPaid: 0,
  amountCredited: 0,
  amountDue: 100,
  amountOwedBack: 0,
  status: 'sent',
  ...fields,
});
const invoices = [
  row('INV-1', { status: 'draft', invoiceNumber: 'INV-1' }),
  row('INV-2', { status: 'sent' }),
  // Overdue from the day after its due date (#1753); nothing paid or credited yet.
  row('INV-3', { status: 'overdue' }),
  row('INV-4', { status: 'overdue', amountPaid: 40, amountDue: 60 }),
  // A credit note applied: the server refuses to void it.
  row('INV-5', { status: 'overdue', amountCredited: 30, amountDue: 70 }),
  row('INV-6', { status: 'partially_paid', amountPaid: 40, amountDue: 60 }),
  row('INV-7', { status: 'paid', amountPaid: 100, amountDue: 0 }),
  row('INV-8', { status: 'void' }),
];

const api = vi.hoisted(() => ({ list: vi.fn() }));
vi.mock('@/app/lib/invoices-api', () => ({ invoicesApi: api }));
vi.mock('@/app/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'user-1' }, loading: false }) }));
const workspace = { currentWorkspace: { id: 'ws-1', currency: 'EUR' }, loading: false };
vi.mock('@/app/contexts/WorkspaceContext', () => ({ useWorkspace: () => workspace }));
vi.mock('@/app/components/mobile/quick-actions-store', () => ({ useQuickActions: () => undefined }));
vi.mock('@/app/components/import-wizard/ImportFromFileButton', () => ({
  ImportFromFileButton: () => null,
}));
vi.mock('@/app/components/versions/ReadOnlyHint', () => ({ ReadOnlyHint: () => null }));
vi.mock('./InvoiceAgeingPanel', () => ({ InvoiceAgeingPanel: () => null }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/app/i18n', () => {
  // Any path of keys reads as its last key: t.actions.void.value === 'void'.
  const keys = (name: string): unknown =>
    new Proxy(Object.assign(() => name, { value: name, toString: () => name }), {
      get: (target, key) =>
        typeof key === 'symbol' || key in target ? Reflect.get(target, key) : keys(key),
    });
  return { useIntlayer: () => keys('root'), useLocale: () => ({ locale: 'en' }) };
});

import { InvoicesListView } from './InvoicesListView';

describe('InvoicesListView, which rows offer Void', () => {
  it('offers Void until money came in or a credit note was applied, overdue ones included', async () => {
    api.list.mockResolvedValue({ data: invoices, total: invoices.length, page: 1, totalPages: 1 });
    render(<InvoicesListView />);

    await screen.findByText('INV-8');
    const offered = invoices
      .map(invoice => invoice.invoiceNumber)
      .filter(number => {
        const tr = screen.getByText(number).closest('tr') as HTMLElement;
        return within(tr).queryByRole('button', { name: 'void' }) !== null;
      });

    expect(offered).toEqual(['INV-1', 'INV-2', 'INV-3']);
  });
});

describe('InvoicesListView, what the amount column counts (#1749)', () => {
  /** The amount cell of a row: the total, then what is still owed or owed back. */
  async function amountCell(rows: ReturnType<typeof row>[], number: string): Promise<string> {
    api.list.mockResolvedValue({ data: rows, total: rows.length, page: 1, totalPages: 1 });
    render(<InvoicesListView />);
    const tr = (await screen.findByText(number)).closest('tr') as HTMLElement;
    const cells = within(tr).getAllByRole('cell');
    return cells[cells.length - 2]?.textContent ?? '';
  }

  it('heads the column as the total', async () => {
    api.list.mockResolvedValue({ data: [row('INV-1', {})], total: 1, page: 1, totalPages: 1 });
    render(<InvoicesListView />);

    expect(await screen.findByRole('columnheader', { name: 'total' })).toBeInTheDocument();
  });

  it('counts a credit note in what is still due, with nothing paid', async () => {
    const credited = row('INV-11', { total: '246.00', amountCredited: 46, amountDue: 200 });

    expect(await amountCell([credited], 'INV-11')).toBe('€246.00amountCredited €46.00amountDue €200.00');
  });

  it('says what is owed back to the client when a credit follows the full payment', async () => {
    const overpaid = row('INV-12', {
      status: 'paid',
      total: '615.00',
      amountPaid: 615,
      amountCredited: 123,
      amountDue: 0,
      amountOwedBack: 123,
    });

    const cell = await amountCell([overpaid], 'INV-12');
    expect(cell).toBe('€615.00amountCredited €123.00amountOwedBack €123.00');
    expect(cell).not.toMatch(/[-−]/);
  });

  it('names the credit on an invoice credited in full, where nothing was paid', async () => {
    const settled = row('INV-14', {
      status: 'paid',
      total: '246.00',
      amountCredited: 246,
      amountDue: 0,
    });

    expect(await amountCell([settled], 'INV-14')).toBe('€246.00amountCredited €246.00');
  });

  it('names the credit when the rest was paid and nothing is left', async () => {
    const settled = row('INV-15', {
      status: 'paid',
      total: '246.00',
      amountPaid: 200,
      amountCredited: 46,
      amountDue: 0,
    });

    expect(await amountCell([settled], 'INV-15')).toBe('€246.00amountCredited €46.00');
  });

  it('shows only the total while nothing came off', async () => {
    expect(await amountCell([row('INV-13', {})], 'INV-13')).toBe('€100.00');
  });
});
