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
