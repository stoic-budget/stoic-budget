// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicInvoiceView } from '@/app/lib/contracts';
import { apiResponse } from '@/app/test/api-response';
import SharedInvoicePage from './page';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));

vi.mock('@/app/lib/api', () => ({ default: api, apiBaseUrl: 'http://api.test' }));
vi.mock('next/navigation', () => ({ useParams: () => ({ token: 'share-token' }) }));
vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({ notFound: { value: 'Invoice not found' } }),
}));

const labels = {
  invoice: 'Invoice',
  description: 'Description',
  quantity: 'Qty',
  unitPrice: 'Unit price',
  amountOwedBack: 'Owed back to you',
  amount: 'Amount',
  subtotal: 'Subtotal',
  tax: 'Tax',
  total: 'Total',
  amountPaid: 'Paid',
  amountCredited: 'Credited',
  amountDue: 'Amount due',
  statusSent: 'Awaiting payment',
  statusPartiallyPaid: 'Partially paid',
  statusPaid: 'Paid',
  statusOverdue: 'Overdue',
  download: 'Download PDF',
};

/** An invoice of 12.30 EUR from ACME Studio to Member One, nothing paid yet. */
function viewOf(overrides: Partial<PublicInvoiceView> = {}): PublicInvoiceView {
  return {
    number: 'INV-0001',
    status: 'sent',
    issueDate: '2026-03-01',
    dueDate: '2026-03-15',
    currency: 'EUR',
    subtotal: '12.30',
    taxTotal: '0.00',
    total: '12.30',
    amountPaid: '0.00',
    amountCredited: '0.00',
    amountDue: '12.30',
    amountOwedBack: '0.00',
    pricesIncludeTax: false,
    pricingVersion: 2,
    notes: null,
    locale: 'en',
    labels,
    issuer: {
      legalName: 'ACME Studio',
      addressLines: null,
      registrationId: null,
      taxId: null,
      email: null,
      phone: null,
      website: null,
      bankName: null,
      bankAccount: null,
      bankCode: null,
      paymentInstructions: null,
      invoiceFooter: null,
      logoUrl: null,
    },
    billedTo: { name: 'Member One', addressLines: null, taxId: null },
    lines: [
      {
        description: 'Consulting',
        quantity: '1',
        unitPrice: '12.30',
        adjustmentPercent: null,
        amount: '12.30',
      },
    ],
    ...overrides,
  };
}

/** The figure printed next to a label in the totals. */
function figureOf(label: string): string | null {
  const row = screen.getByText(label, { selector: 'span' }).parentElement as HTMLElement;
  return within(row).getAllByText(/EUR/)[0]?.textContent ?? null;
}

async function open(view: PublicInvoiceView) {
  api.get.mockResolvedValue(apiResponse(view));
  render(<SharedInvoicePage />);
  await screen.findByText('INV-0001');
}

describe("the client's share link (#1750)", () => {
  beforeEach(() => {
    api.get.mockReset();
  });

  it('shows what was paid and the amount still due after a part payment', async () => {
    await open(viewOf({ status: 'partially_paid', amountPaid: '5.00', amountDue: '7.30' }));

    expect(screen.getByText('Partially paid')).toBeTruthy();
    expect(figureOf('Total')).toBe('12.30 EUR');
    expect(figureOf('Paid')).toBe('5.00 EUR');
    expect(figureOf('Amount due')).toBe('7.30 EUR');
    expect(screen.queryByText('Credited')).toBeNull();
  });

  it('shows a credit note taken off what is owed', async () => {
    await open(
      viewOf({
        subtotal: '246.00',
        total: '246.00',
        amountCredited: '46.00',
        amountDue: '200.00',
        lines: [{ ...viewOf().lines[0], unitPrice: '246.00', amount: '246.00' }],
      }),
    );

    expect(screen.getByText('Awaiting payment')).toBeTruthy();
    expect(figureOf('Credited')).toBe('46.00 EUR');
    expect(figureOf('Amount due')).toBe('200.00 EUR');
  });

  it('shows only the total while nothing was paid or credited', async () => {
    await open(viewOf());

    expect(screen.getByText('Awaiting payment')).toBeTruthy();
    expect(figureOf('Total')).toBe('12.30 EUR');
    expect(screen.queryByText('Amount due')).toBeNull();
    expect(screen.queryByText('Credited')).toBeNull();
  });

  it('words a refund as owed back to the client, never as a negative amount due', async () => {
    await open(
      viewOf({
        status: 'paid',
        amountPaid: '12.30',
        amountCredited: '2.30',
        amountDue: '0.00',
        amountOwedBack: '2.30',
      }),
    );

    expect(screen.getByText('Paid', { selector: '[data-status] *, [data-status]' })).toBeTruthy();
    expect(figureOf('Owed back to you')).toBe('2.30 EUR');
    expect(screen.queryByText('Amount due')).toBeNull();
    // No amount anywhere on the page carries a minus sign.
    expect(document.body.textContent).not.toMatch(/[-−]\d+\.\d{2} EUR/);
  });

  // The owner's page names a paid invoice settled away from its total; the client's link never does.
  it('never names a difference from the total on a paid invoice', async () => {
    await open(viewOf({ status: 'paid', amountPaid: '12.00', amountDue: '0.00' }));

    expect(document.body.textContent).not.toMatch(/than the total/);
    expect(document.body.textContent).not.toContain('0.30 EUR');
  });

  it('keeps a long label apart from its amount', async () => {
    await open(viewOf({ status: 'partially_paid', amountPaid: '5.00', amountDue: '7.30' }));

    const amount = screen.getByText('7.30 EUR', { selector: 'span' });
    expect(getComputedStyle(amount).whiteSpace).toBe('nowrap');
    expect(getComputedStyle(amount.parentElement as HTMLElement).gap).toBe('16px');
  });

  it('keeps the line table to description, quantity, unit price and amount', async () => {
    await open(viewOf());

    const headers = screen.getAllByRole('columnheader').map(header => header.textContent);
    expect(headers).toEqual(['Description', 'Qty', 'Unit price', 'Amount']);
  });
});
