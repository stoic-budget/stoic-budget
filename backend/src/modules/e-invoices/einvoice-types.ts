/** UNTDID 1001 codes Peppol BIS Billing lists for a credit note. */
const CREDIT_NOTE_TYPES = new Set(['81', '83', '381', '396', '532']);

export const isCreditNoteType = (typeCode: string | null): boolean =>
  CREDIT_NOTE_TYPES.has(typeCode ?? '');

/** ZUGFeRD's MINIMUM and BASIC-WL profiles are not EN 16931 invoices. */
export function meetsEn16931(profile: string | null): boolean {
  return !(profile && /(minimum|basicwl|basic-wl)/i.test(profile));
}
