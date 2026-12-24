import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type EInvoice, parseEInvoiceXml } from '@/modules/e-invoices/einvoice-reader';
import {
  bookedAmountOf,
  parsedDocumentOf,
  summarizeEInvoice,
} from '@/modules/e-invoices/einvoice-summary';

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

  it('counts a rounding amount as rounding, not as a deposit (#2019)', () => {
    // KoSIT case 01.17a: total 336.90, rounding 0.01, due 336.91, nothing prepaid.
    const fixtures = join(__dirname, '../../../fixtures/e-invoices/xrechnung');
    for (const file of ['01.17a-INVOICE_ubl.xml', '01.17a-INVOICE_uncefact.xml']) {
      const invoice = parseEInvoiceXml(readFileSync(join(fixtures, file), 'utf8'));
      expect(invoice?.rounding).toBe(0.01);
      expect(summarizeEInvoice(invoice as EInvoice)).toMatchObject({ amountDue: 336.91, prepaid: 0 });
    }
    // Rounded down to the nearest five cents: 0.02 off the due amount is not a payment.
    const roundedDown = { ...invoiceOf(GROSS - 0.02), rounding: -0.02 };
    expect(summarizeEInvoice(roundedDown).prepaid).toBe(0);
    const prepaidAndRounded = { ...invoiceOf(69.01), rounding: 0.01 };
    expect(summarizeEInvoice(prepaidAndRounded).prepaid).toBe(GROSS - 69);
  });

  it('works the prepaid amount out in cents', () => {
    // 336.9 - 200 is 136.89999… in floating point.
    expect(summarizeEInvoice(invoiceOf(200, 336.9)).prepaid).toBe(136.9);
  });
});

describe('bookedAmountOf', () => {
  it('books what is still due of a partly prepaid invoice', () => {
    expect(bookedAmountOf({ amount: GROSS, einvoice: { amountDue: 69 } })).toBe(69);
  });

  it('books the total when nothing or everything was prepaid, or for any other receipt', () => {
    expect(bookedAmountOf({ amount: GROSS, einvoice: { amountDue: GROSS } })).toBe(GROSS);
    expect(bookedAmountOf({ amount: GROSS, einvoice: { amountDue: 0 } })).toBe(GROSS);
    expect(bookedAmountOf({ amount: GROSS, einvoice: { amountDue: null } })).toBe(GROSS);
    expect(bookedAmountOf({ amount: GROSS, einvoice: undefined })).toBe(GROSS);
    expect(bookedAmountOf({ amount: undefined, einvoice: { amountDue: 69 } })).toBeUndefined();
  });
});
