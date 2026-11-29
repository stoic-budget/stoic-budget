import type { EInvoice } from '@/modules/e-invoices/einvoice-reader';
import { parsedDocumentOf, summarizeEInvoice } from '@/modules/e-invoices/einvoice-summary';

const party = {
  name: 'ACME Supplies GmbH',
  vatId: 'DE000000000',
  taxNumber: null,
  countryCode: 'DE',
  address: null,
};

const GROSS = 119;
const TAX = 19;

function invoiceOf(payable: number | null, grossTotal: number | null = GROSS): EInvoice {
  return {
    syntax: 'cii',
    profile: 'urn:cen.eu:en16931:2017',
    meetsEn16931: true,
    typeCode: '380',
    isCreditNote: false,
    number: 'INV-1',
    issueDate: '2026-11-02',
    dueDate: '2026-11-16',
    deliveryDate: null,
    currency: 'EUR',
    buyerReference: null,
    seller: party,
    buyer: { ...party, name: 'Member One' },
    iban: null,
    netTotal: GROSS - TAX,
    taxTotal: TAX,
    grossTotal,
    payable,
    vat: [{ category: 'S', rate: 19, base: GROSS - TAX, tax: TAX, exemptionReason: null }],
    lines: [],
  };
}

describe('e-invoice amount', () => {
  it('records a partly prepaid invoice at its total and keeps what is still due', () => {
    const due = 69;
    const invoice = invoiceOf(due);
    expect(parsedDocumentOf(invoice).totalAmount).toBe(GROSS);
    expect(summarizeEInvoice(invoice)).toMatchObject({ amountDue: due, prepaid: GROSS - due });
  });

  it('records a fully prepaid invoice at its total, not at 0', () => {
    const invoice = invoiceOf(0);
    expect(parsedDocumentOf(invoice).totalAmount).toBe(GROSS);
    expect(summarizeEInvoice(invoice)).toMatchObject({ amountDue: 0, prepaid: GROSS });
  });

  it('an invoice with nothing prepaid owes its total', () => {
    const invoice = invoiceOf(GROSS);
    expect(parsedDocumentOf(invoice).totalAmount).toBe(GROSS);
    expect(summarizeEInvoice(invoice)).toMatchObject({ amountDue: GROSS, prepaid: 0 });
  });

  it('falls back to the amount due when the total is missing', () => {
    const invoice = invoiceOf(69, null);
    expect(parsedDocumentOf(invoice).totalAmount).toBe(69);
    expect(summarizeEInvoice(invoice)).toMatchObject({ amountDue: 69, prepaid: null });
  });
});
