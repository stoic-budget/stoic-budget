/** UNTDID 1001 codes Peppol BIS Billing lists for a credit note. */
const CREDIT_NOTE_TYPES = new Set(['81', '83', '381', '396', '532']);

export const isCreditNoteType = (typeCode: string | null): boolean =>
  CREDIT_NOTE_TYPES.has(typeCode ?? '');

/** ZUGFeRD's MINIMUM and BASIC-WL profiles are not EN 16931 invoices. */
export function meetsEn16931(profile: string | null): boolean {
  return !(profile && /(minimum|basicwl|basic-wl)/i.test(profile));
}

export type EInvoiceSyntax = 'ubl' | 'cii';

export interface EInvoiceParty {
  name: string | null;
  vatId: string | null;
  /** Steuernummer and the like (CII scheme FC). */
  taxNumber: string | null;
  countryCode: string | null;
  address: string | null;
}

export interface EInvoiceVatBreakdown {
  /** UNCL 5305: S standard, Z zero, E exempt, AE reverse charge, K intra-EU, G export, O outside scope, L/M Canary/Ceuta. */
  category: string;
  rate: number | null;
  base: number;
  tax: number;
  exemptionReason: string | null;
}

export interface EInvoiceLine {
  name: string;
  quantity: number | null;
  unitCode: string | null;
  net: number;
  vatCategory: string | null;
  vatRate: number | null;
}

export interface EInvoice {
  syntax: EInvoiceSyntax;
  /** BT-24, the specification the invoice claims (e.g. XRechnung 3.0, Factur-X EN 16931). */
  profile: string | null;
  /** False for ZUGFeRD MINIMUM and BASIC-WL: not an e-invoice under § 14 UStG. */
  meetsEn16931: boolean;
  /** UNCL 1001: 380 invoice, 381 credit note, 384 corrected invoice, 389 self-billed… */
  typeCode: string | null;
  isCreditNote: boolean;
  number: string | null;
  issueDate: string | null;
  dueDate: string | null;
  deliveryDate: string | null;
  currency: string | null;
  buyerReference: string | null;
  seller: EInvoiceParty;
  buyer: EInvoiceParty;
  iban: string | null;
  /** BT-109, BT-110, BT-112, BT-115. */
  netTotal: number | null;
  taxTotal: number | null;
  grossTotal: number | null;
  payable: number | null;
  /** BT-114, the rounding added to reach the amount due (BR-CO-16). */
  rounding?: number | null;
  vat: EInvoiceVatBreakdown[];
  lines: EInvoiceLine[];
}
