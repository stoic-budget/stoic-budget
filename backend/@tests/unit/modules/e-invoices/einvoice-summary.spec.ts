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

  it('reads the rounding of a negative invoice positive too, so nothing reads as prepaid', () => {
    // A negative invoice (#1851): total -GROSS, rounding -0.01, due -(GROSS + 0.01).
    const negative = { ...invoiceOf(0 - (GROSS + 0.01), 0 - GROSS), rounding: -0.01 };
    expect(summarizeEInvoice(negative)).toMatchObject({ amountDue: GROSS + 0.01, prepaid: 0 });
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

/** A negative invoice (380) or correction (384) credits money back (#1851). */
describe('negative e-invoice totals (#1851)', () => {
  const NET = GROSS - TAX;
  const negative = (payable: number | null, grossTotal: number | null = -GROSS): EInvoice => ({
    ...invoiceOf(payable, grossTotal),
    netTotal: -NET,
    taxTotal: -TAX,
    vat: [{ category: 'S', rate: 19, base: -NET, tax: -TAX, exemptionReason: null }],
    lines: [
      {
        name: 'Wireless Buds',
        quantity: -1,
        unitCode: 'C62',
        net: -NET,
        vatCategory: 'S',
        vatRate: 19,
      },
    ],
  });
  /** Every figure of a money-back document, read positive. */
  const credited = {
    parsed: {
      transactionType: 'income',
      totalAmount: GROSS,
      tax: TAX,
      subtotal: NET,
      lineItems: [{ description: 'Wireless Buds', quantity: 1, amount: NET }],
    },
    summary: {
      amountDue: GROSS,
      prepaid: 0,
      vat: [{ category: 'S', rate: 19, base: NET, tax: TAX, exemptionReason: null }],
    },
  };

  it.each(['380', '384'])('books a %s with negative totals as income of the positive total', code => {
    const invoice = { ...negative(-GROSS), typeCode: code };
    expect(parsedDocumentOf(invoice)).toMatchObject({ transactionType: 'income', totalAmount: GROSS });
    expect(summarizeEInvoice(invoice)).toMatchObject({ amountDue: GROSS, prepaid: 0 });
  });

  it('reads the direction from the amount due when the total is missing', () => {
    const invoice = negative(-69, null);
    expect(parsedDocumentOf(invoice)).toMatchObject({ transactionType: 'income', totalAmount: 69 });
    expect(summarizeEInvoice(invoice)).toMatchObject({ amountDue: 69, prepaid: null });
  });

  it('books only what is still due of a partly settled negative invoice', () => {
    const due = 69;
    const invoice = negative(-due);
    const parsed = parsedDocumentOf(invoice);
    const einvoice = summarizeEInvoice(invoice);
    expect(einvoice).toMatchObject({ amountDue: due, prepaid: GROSS - due });
    expect(bookedAmountOf({ amount: parsed.totalAmount, einvoice })).toBe(due);
  });

  it('keeps a credit note income whatever the sign of its totals', () => {
    const positive = { ...invoiceOf(GROSS), typeCode: '381', isCreditNote: true };
    expect(parsedDocumentOf(positive)).toMatchObject({ transactionType: 'income', totalAmount: GROSS });
  });

  it.each([
    ['380', false],
    ['384', false],
    ['381', true],
  ])('reads every figure of a %s with negative totals as positive', (code, isCreditNote) => {
    const invoice = { ...negative(-GROSS), typeCode: code, isCreditNote };
    expect(parsedDocumentOf(invoice)).toMatchObject(credited.parsed);
    expect(summarizeEInvoice(invoice)).toMatchObject(credited.summary);
  });

  it('a negative credit note books its positive amount due', () => {
    const invoice = { ...negative(-GROSS), typeCode: '381', isCreditNote: true };
    const parsed = parsedDocumentOf(invoice);
    const einvoice = summarizeEInvoice(invoice);
    expect(bookedAmountOf({ amount: parsed.totalAmount, einvoice })).toBe(GROSS);
  });

  it('reads a negative total with a positive amount due without failing', () => {
    const invoice = negative(GROSS);
    expect(parsedDocumentOf(invoice)).toMatchObject({ transactionType: 'income', totalAmount: GROSS });
    expect(() => summarizeEInvoice(invoice)).not.toThrow();
  });

  it('reads a line count positive when the minus sits on the price', () => {
    const invoice = negative(-GROSS);
    const [line] = invoice.lines;
    const priced = { ...invoice, lines: line ? [{ ...line, quantity: 1 }] : [] };
    expect(parsedDocumentOf(priced).lineItems).toEqual(credited.parsed.lineItems);
  });

  it('keeps an ordinary invoice an expense', () => {
    expect(parsedDocumentOf(invoiceOf(GROSS))).toMatchObject({
      transactionType: 'expense',
      totalAmount: GROSS,
    });
  });
});
