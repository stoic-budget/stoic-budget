// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

// Every key answers its own name as `value`, at any depth.
const words = (name: string): unknown =>
  new Proxy(
    {},
    {
      get: (_, key: string) =>
        key === 'value' || key === 'toString' ? (key === 'value' ? name : () => name) : words(key),
    },
  );
vi.mock('@/app/i18n', () => ({
  useIntlayer: () => words(''),
  useLocale: () => ({ locale: 'en' }),
}));

import type { Invoice } from '@/app/lib/invoices-api';
import { CreditNoteDialog } from './CreditNoteDialog';

const invoice = (over: Partial<Invoice>): Invoice =>
  ({
    id: 'inv-1',
    invoiceNumber: 'INV-1',
    currency: 'JPY',
    total: '1000',
    pricingVersion: 3,
    ...over,
  }) as Invoice;

const open = (inv: Invoice, creditable: number) => {
  const onConfirm = vi.fn();
  render(
    <CreditNoteDialog
      invoice={inv}
      creditable={creditable}
      submitting={false}
      onClose={() => undefined}
      onConfirm={onConfirm}
    />,
  );
  const field = screen.getByLabelText('creditNoteAmount') as HTMLInputElement;
  const confirm = screen.getByText('creditNoteConfirm').closest('button') as HTMLButtonElement;
  return { onConfirm, field, confirm };
};

describe('CreditNoteDialog on a yen invoice', () => {
  it('rounds a typed amount to whole yen on a new invoice and sends that figure', () => {
    const { onConfirm, field, confirm } = open(invoice({}), 1000);

    fireEvent.change(field, { target: { value: '400.4' } });
    fireEvent.click(confirm);

    expect(field.step).toBe('1');
    expect(onConfirm.mock.calls[0][0].applications[0].amount).toBe(400);
  });

  it('refuses an amount that rounds up beyond what can be credited', () => {
    const { field, confirm } = open(invoice({}), 1000);

    fireEvent.change(field, { target: { value: '1000.6' } });

    expect(confirm.disabled).toBe(true);
  });

  it('keeps hundredths on an invoice issued before whole-yen pricing', () => {
    const { onConfirm, field, confirm } = open(invoice({ pricingVersion: 2, total: '1000.49' }), 1000.49);

    fireEvent.change(field, { target: { value: '400.45' } });
    fireEvent.click(confirm);

    expect(field.step).toBe('0.01');
    expect(onConfirm.mock.calls[0][0].applications[0].amount).toBe(400.45);
  });
});
