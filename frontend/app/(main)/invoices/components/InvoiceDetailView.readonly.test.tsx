// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const base = {
  id: 'inv-1',
  clientId: 'client-1',
  client: { id: 'client-1', name: 'ACME Store', email: 'member-1@example.com' },
  issueDate: '2026-11-01',
  dueDate: '2026-12-01',
  deliveryDate: '2026-11-01',
  currency: 'EUR',
  total: '100.00',
  subtotal: '100.00',
  taxTotal: '0.00',
  lineItems: [],
  pricesIncludeTax: false,
  isRecurring: false,
  recurrenceInterval: null,
};
const api = vi.hoisted(() => ({ getOne: vi.fn(), deliveries: vi.fn(async () => []) }));
vi.mock('@/app/lib/invoices-api', () => ({ invoicesApi: api, clientsApi: { list: vi.fn(async () => []) } }));
vi.mock('@/app/lib/credit-notes-api', () => ({
  creditNotesApi: { list: vi.fn(async () => []), forInvoice: vi.fn(async () => []) },
}));
vi.mock('@/app/lib/api', () => ({ default: { get: vi.fn(async () => ({ data: [] })) } }));
vi.mock('@/app/lib/payables-api', () => ({ payablesApi: {} }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
const workspace = { currentWorkspace: { id: 'ws-1', currency: 'EUR' } };
vi.mock('@/app/contexts/WorkspaceContext', () => ({ useWorkspace: () => workspace }));
// The picker as a plain input: its label and whether it can be changed.
vi.mock('@/app/components/CustomDatePicker', () => ({
  default: ({ label, value, disabled }: { label: string; value: string; disabled?: boolean }) => (
    <input aria-label={String(label)} defaultValue={value} disabled={disabled} />
  ),
}));
vi.mock('./PeppolPanel', () => ({ PeppolPanel: () => null }));
vi.mock('./invoice-wizard/InvoiceWizard', () => ({ InvoiceWizard: () => null }));
vi.mock('@/app/i18n', () => {
  // Any path of keys reads as its last key: t.detail.draftTitle.value === 'draftTitle'.
  const keys = (name: string): unknown =>
    new Proxy(Object.assign(() => name, { value: name, toString: () => name }), {
      get: (target, key) =>
        typeof key === 'symbol' || key in target ? Reflect.get(target, key) : keys(key),
    });
  return { useIntlayer: () => keys('root'), useLocale: () => ({ locale: 'en' }) };
});

import { InvoiceDetailView } from './InvoiceDetailView';

describe('InvoiceDetailView, what can be changed and what it is called', () => {
  beforeEach(() => {
    api.getOne.mockReset();
  });

  it("shows a paid invoice's dates as fields that cannot be changed", async () => {
    api.getOne.mockResolvedValue({ ...base, status: 'paid', invoiceNumber: 'INV-0007' });
    render(<InvoiceDetailView invoiceId="inv-1" />);

    for (const label of ['issueDate', 'dueDate', 'deliveryDate']) {
      expect(await screen.findByLabelText(label)).toBeDisabled();
    }
  });

  it('calls a saved draft without a number a draft, not a new invoice', async () => {
    api.getOne.mockResolvedValue({ ...base, status: 'draft', invoiceNumber: null });
    render(<InvoiceDetailView invoiceId="inv-1" />);

    expect(await screen.findByRole('heading', { name: 'draftTitle' })).toBeInTheDocument();
    expect(screen.queryByText('newTitle')).toBeNull();
  });

  it('keeps "New invoice" for one not saved yet', async () => {
    render(<InvoiceDetailView invoiceId="new" />);

    expect(await screen.findByRole('heading', { name: 'newTitle' })).toBeInTheDocument();
  });

  // Overdue from the day after its due date (#1753): until money comes in it can still be withdrawn.
  it('offers Void on an overdue invoice nothing has been paid on', async () => {
    api.getOne.mockResolvedValue({
      ...base,
      status: 'overdue',
      invoiceNumber: 'INV-0008',
      payableId: 'payable-1',
      amountPaid: 0,
    });
    render(<InvoiceDetailView invoiceId="inv-1" />);

    expect(await screen.findByRole('button', { name: 'void' })).toBeInTheDocument();
  });

  it('offers no Void once part of an overdue invoice is paid', async () => {
    api.getOne.mockResolvedValue({
      ...base,
      status: 'overdue',
      invoiceNumber: 'INV-0009',
      payableId: 'payable-1',
      amountPaid: 40,
    });
    render(<InvoiceDetailView invoiceId="inv-1" />);

    expect(await screen.findByRole('button', { name: 'recordPayment' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'void' })).toBeNull();
  });

  it('offers no Void on an overdue invoice a credit note was applied to', async () => {
    api.getOne.mockResolvedValue({
      ...base,
      status: 'overdue',
      invoiceNumber: 'INV-0010',
      payableId: 'payable-1',
      amountPaid: 0,
      amountCredited: 30,
    });
    render(<InvoiceDetailView invoiceId="inv-1" />);

    expect(await screen.findByRole('button', { name: 'recordPayment' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'void' })).toBeNull();
  });

  it('names an invoice that failed to load by the section, not as a draft', async () => {
    // Not found, as the API answers it.
    api.getOne.mockImplementation(() => Promise.reject({ response: { status: 404 } }));
    render(<InvoiceDetailView invoiceId="inv-1" />);

    expect(await screen.findByRole('heading', { name: 'title' })).toBeInTheDocument();
    expect(screen.queryByText('draftTitle')).toBeNull();
  });
});
