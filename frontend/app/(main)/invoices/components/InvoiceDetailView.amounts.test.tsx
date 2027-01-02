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

/** A sent invoice of `total` with what was paid and credited on it, as the server answers it. */
function sentInvoice(total: number, amounts: Record<string, number>) {
  return {
    ...base,
    total: total.toFixed(2),
    subtotal: total.toFixed(2),
    status: 'sent',
    invoiceNumber: 'INV-0020',
    payableId: 'payable-1',
    amountPaid: 0,
    amountCredited: 0,
    amountOwedBack: 0,
    ...amounts,
  };
}

/** The figure printed beside a label in the totals. */
async function figureOf(label: string): Promise<string | null> {
  const name = await screen.findByText(label);
  return (name.parentElement as HTMLElement).lastElementChild?.textContent ?? null;
}

describe('InvoiceDetailView, what was paid, credited and is still owed (#1749)', () => {
  beforeEach(() => {
    api.getOne.mockReset();
  });

  it('shows a credit note on an unpaid invoice, and the amount still due', async () => {
    api.getOne.mockResolvedValue(sentInvoice(246, { amountCredited: 46, amountDue: 200 }));
    render(<InvoiceDetailView invoiceId="inv-1" />);

    expect(await figureOf('amountCredited')).toBe('€46.00');
    expect(await figureOf('amountDue')).toBe('€200.00');
    expect(screen.queryByText('amountPaid')).toBeNull();
  });

  it('shows a credit on a paid invoice as owed back to the client, never a negative due', async () => {
    api.getOne.mockResolvedValue(
      sentInvoice(615, {
        amountPaid: 615,
        amountCredited: 123,
        amountDue: 0,
        amountOwedBack: 123,
      }),
    );
    render(<InvoiceDetailView invoiceId="inv-1" />);

    expect(await figureOf('amountCredited')).toBe('€123.00');
    expect(await figureOf('amountPaid')).toBe('€615.00');
    expect(await figureOf('amountOwedBack')).toBe('€123.00');
    expect(screen.queryByText('amountDue')).toBeNull();
    expect(document.body.textContent).not.toMatch(/[-−]€/);
  });

  it('shows paid, credited and due together when both came off', async () => {
    api.getOne.mockResolvedValue(
      sentInvoice(246, { amountPaid: 100, amountCredited: 46, amountDue: 100 }),
    );
    render(<InvoiceDetailView invoiceId="inv-1" />);

    expect(await figureOf('amountPaid')).toBe('€100.00');
    expect(await figureOf('amountCredited')).toBe('€46.00');
    expect(await figureOf('amountDue')).toBe('€100.00');
  });

  it('shows neither paid nor due while nothing came off', async () => {
    api.getOne.mockResolvedValue(sentInvoice(246, { amountDue: 246 }));
    render(<InvoiceDetailView invoiceId="inv-1" />);

    expect(await screen.findByRole('button', { name: 'recordPayment' })).toBeInTheDocument();
    expect(screen.queryByText('amountDue')).toBeNull();
    expect(screen.queryByText('amountCredited')).toBeNull();
  });
});
