import type { ParsedDocument } from '../parsing/interfaces/parsed-document.interface';
import type { EInvoice, EInvoiceVatBreakdown } from './einvoice-reader';

/** What a receipt keeps of an e-invoice's XML, beyond the usual parsed fields. */
export interface EInvoiceSummary {
  syntax: EInvoice['syntax'];
  profile: string | null;
  /** False for ZUGFeRD MINIMUM / BASIC-WL: then it is not an e-invoice under § 14 UStG. */
  meetsEn16931: boolean;
  typeCode: string | null;
  number: string | null;
  dueDate: string | null;
  deliveryDate: string | null;
  iban: string | null;
  seller: {
    name: string | null;
    vatId: string | null;
    taxNumber: string | null;
    countryCode: string | null;
  };
  /** The invoice says the buyer owes the VAT (UNCL 5305 AE) or it is an intra-Community supply (K). */
  reverseCharge: boolean;
  vat: EInvoiceVatBreakdown[];
  /** BT-115, what is left to pay; the receipt's amount is the total (BT-112). */
  amountDue?: number | null;
  /** Total plus rounding minus amount due: a deposit, or a card or PayPal payment before the invoice. */
  prepaid?: number | null;
}

/**
 * What a receipt's own row books (no bank row attached). The receipt keeps the
 * total; a partly prepaid invoice books only what is still due, since the
 * deposit was paid before and is its own bank row (#1130). Fully prepaid (due
 * 0) books the total: that payment is the bank row a later import repeats.
 */
export function bookedAmountOf({
  amount,
  einvoice,
}: {
  amount?: number;
  einvoice?: Pick<EInvoiceSummary, 'amountDue'>;
}): number | undefined {
  const due = einvoice?.amountDue;
  return typeof amount === 'number' && typeof due === 'number' && due > 0 && due < amount
    ? due
    : amount;
}

/**
 * How long before its date a fully prepaid invoice may have been paid: a card
 * or PayPal charge at the order, days or weeks before the invoice is issued.
 */
export const PREPAID_LOOKBACK_DAYS = 30;

/** Paid in full before it came (amount due 0): its bank row may be weeks earlier. */
export function isFullyPrepaid({
  amount,
  einvoice,
}: {
  amount?: number;
  einvoice?: Pick<EInvoiceSummary, 'amountDue'>;
}): boolean {
  return typeof amount === 'number' && amount > 0 && einvoice?.amountDue === 0;
}

/** Validation issue codes an e-invoice can raise, shown like any other. */
export const EINVOICE_ISSUES = {
  notEn16931: 'einvoice_not_en16931',
  totalsDisagree: 'einvoice_totals_disagree',
} as const;

const cents = (value: number) => Math.round(value * 100);

/**
 * A document whose total is negative credits money back: a Peppol negative
 * invoice (380), a correction (384) or a credit note (381) written with a
 * minus (#1851).
 */
function hasNegativeTotal(invoice: EInvoice): boolean {
  const total = invoice.grossTotal ?? invoice.payable;
  return total !== null && total < 0;
}

/**
 * The invoice with every figure read positive when its total is negative, as
 * a money-back document (`0 - x`: never -0). Otherwise as it is.
 */
function creditedInvoice(invoice: EInvoice): EInvoice {
  if (!hasNegativeTotal(invoice)) {
    return invoice;
  }
  const flip = (value: number) => 0 - value;
  const flipOrNull = (value: number | null) => (value === null ? null : flip(value));
  return {
    ...invoice,
    netTotal: flipOrNull(invoice.netTotal),
    taxTotal: flipOrNull(invoice.taxTotal),
    grossTotal: flipOrNull(invoice.grossTotal),
    payable: flipOrNull(invoice.payable),
    rounding: invoice.rounding === undefined ? undefined : flipOrNull(invoice.rounding),
    vat: invoice.vat.map(item => ({ ...item, base: flip(item.base), tax: flip(item.tax) })),
    lines: invoice.lines.map(line => ({
      ...line,
      // A line may carry the minus on its quantity or on its price: read the count positive.
      quantity: line.quantity === null ? null : Math.abs(line.quantity),
      net: flip(line.net),
    })),
  };
}

export function summarizeEInvoice(document: EInvoice): EInvoiceSummary {
  const invoice = creditedInvoice(document);
  const { grossTotal, payable } = invoice;
  return {
    syntax: invoice.syntax,
    profile: invoice.profile,
    meetsEn16931: invoice.meetsEn16931,
    typeCode: invoice.typeCode,
    number: invoice.number,
    dueDate: invoice.dueDate,
    deliveryDate: invoice.deliveryDate,
    iban: invoice.iban,
    seller: {
      name: invoice.seller.name,
      vatId: invoice.seller.vatId,
      taxNumber: invoice.seller.taxNumber,
      countryCode: invoice.seller.countryCode,
    },
    reverseCharge: invoice.vat.some(item => item.category === 'AE' || item.category === 'K'),
    vat: invoice.vat,
    amountDue: payable,
    // BR-CO-16: due = total − prepaid + rounding; a rounding cent is no deposit.
    prepaid:
      grossTotal !== null && payable !== null
        ? (cents(grossTotal) + cents(invoice.rounding ?? 0) - cents(payable)) / 100
        : null,
  };
}

/**
 * The invoice as the rest of the receipt pipeline reads documents. Every
 * figure is the XML's own: certain, so confidence is 1. A received invoice
 * is a purchase; a credit note from the supplier, or an invoice with a
 * negative total, is money coming back.
 */
export function parsedDocumentOf(document: EInvoice): ParsedDocument {
  const invoice = creditedInvoice(document);
  const issues: string[] = [];
  if (!invoice.meetsEn16931) {
    issues.push(EINVOICE_ISSUES.notEn16931);
  }
  const vatSum = invoice.vat.reduce((sum, item) => sum + cents(item.tax), 0);
  if (invoice.taxTotal !== null && invoice.vat.length > 0 && vatSum !== cents(invoice.taxTotal)) {
    issues.push(EINVOICE_ISSUES.totalsDisagree);
  }
  const rates = [...new Set(invoice.vat.map(item => item.rate).filter(rate => rate !== null))];
  const certain = 1;
  return {
    documentType: 'invoice',
    transactionType: invoice.isCreditNote || hasNegativeTotal(document) ? 'income' : 'expense',
    // The total, not what is still due: a prepaid invoice cost as much (#1130).
    totalAmount: invoice.grossTotal ?? invoice.payable ?? undefined,
    currency: invoice.currency ?? undefined,
    date: invoice.issueDate ? new Date(`${invoice.issueDate}T00:00:00Z`) : undefined,
    vendor: invoice.seller.name ?? undefined,
    merchantAddress: invoice.seller.address ?? undefined,
    tax: invoice.taxTotal ?? undefined,
    taxRate: rates.length === 1 ? (rates[0] as number) : undefined,
    subtotal: invoice.netTotal ?? undefined,
    lineItems: invoice.lines.map(line => ({
      description: line.name,
      quantity: line.quantity ?? undefined,
      amount: line.net,
    })),
    documentNumber: invoice.number ?? undefined,
    confidence: certain,
    extractionMethod: 'einvoice_xml',
    fieldConfidence: {
      totalAmount: certain,
      transactionType: certain,
      date: certain,
      vendor: certain,
      currency: certain,
      tax: certain,
      lineItems: certain,
    },
    validationIssues: issues,
  };
}
