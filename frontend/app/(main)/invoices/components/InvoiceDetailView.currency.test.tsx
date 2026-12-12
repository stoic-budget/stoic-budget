// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ getOne: vi.fn(), send: vi.fn(), deliveries: vi.fn(async () => []) }));
vi.mock('@/app/lib/invoices-api', () => ({ invoicesApi: api, clientsApi: { list: vi.fn(async () => []) } }));
vi.mock('@/app/lib/credit-notes-api', () => ({
  creditNotesApi: { list: vi.fn(async () => []), forInvoice: vi.fn(async () => []) },
}));
// The form's own lookups (tax rates, clients): empty.
vi.mock('@/app/lib/api', () => ({ default: { get: vi.fn(async () => ({ data: [] })) } }));
vi.mock('@/app/lib/payables-api', () => ({ payablesApi: {} }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
const workspace = { currentWorkspace: { id: 'ws-1', currency: 'KWD' } };
vi.mock('@/app/contexts/WorkspaceContext', () => ({ useWorkspace: () => workspace }));
vi.mock('@/app/components/CustomDatePicker', () => ({ default: () => null }));
vi.mock('./PeppolPanel', () => ({ PeppolPanel: () => null }));
vi.mock('./invoice-wizard/InvoiceWizard', () => ({
  InvoiceWizard: ({ form }: { form: { currency: string } }) => <p>currency:{form.currency}</p>,
}));
vi.mock('@/app/i18n', () => {
  // Any path of keys reads as its last key: t.actions.send.value === 'send'.
  const keys = (name: string): unknown =>
    new Proxy(Object.assign(() => name, { value: name, toString: () => name }), {
      get: (target, key) =>
        typeof key === 'symbol' || key in target ? Reflect.get(target, key) : keys(key),
    });
  return { useIntlayer: () => keys('root'), useLocale: () => ({ locale: 'en' }) };
});

import { InvoiceDetailView } from './InvoiceDetailView';

describe('InvoiceDetailView, a new invoice', () => {
  it('starts in the workspace currency, not the app default', async () => {
    render(<InvoiceDetailView invoiceId="new" />);

    expect(await screen.findByText('currency:KWD')).toBeInTheDocument();
  });
});
