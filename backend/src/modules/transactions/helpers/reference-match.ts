/** A row's bank reference (FITID, CAMT AcctSvcrRef, a CSV transaction ID) and where it came from. */
export interface ReferenceSide {
  reference?: string | null;
  /** The kind of file the row came from (`ofx`, `csv`, …); null when unknown. */
  fileType?: string | null;
}

/**
 * `same`: the bank gave both rows one reference, so they are one payment.
 * `different`: the same kind of file gave them two references, so they are two
 * payments however alike (two coffees at one price). `unknown`: anything else.
 *
 * Only references a bank keeps one per payment are believed: a synced
 * provider id, OFX FITID, CAMT and MT940 references. What a PDF or CSV parser
 * takes for a "document number" is often a variable symbol the payer repeats
 * every month, a store number or a card number, so it says nothing either way.
 */
export type ReferenceVerdict = 'same' | 'different' | 'unknown';

/** Bank-sync rows carry `<account uuid>:<provider id>`; the prefix is part of their source. */
const PROVIDER_KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:/i;
const PER_PAYMENT_FILES = new Set(['ofx', 'camt', 'mt940']);
/** What CAMT and MT940 print when there is no reference. */
const PLACEHOLDERS = new Set(['NOTPROVIDED', 'NONREF']);

const normalize = (value: string | null | undefined): string => {
  const reference = (value ?? '').replace(/\s+/g, '').toUpperCase();
  return PLACEHOLDERS.has(reference) ? '' : reference;
};

const sourceOf = (side: ReferenceSide, reference: string): string | null => {
  const provider = PROVIDER_KEY.exec(reference)?.[0];
  if (provider) return `sync:${provider.toUpperCase()}`;
  return side.fileType && PER_PAYMENT_FILES.has(side.fileType) ? side.fileType : null;
};

export function compareReferences(a: ReferenceSide, b: ReferenceSide): ReferenceVerdict {
  const ref1 = normalize(a.reference);
  const ref2 = normalize(b.reference);
  if (!(ref1 && ref2)) return 'unknown';
  const source = sourceOf(a, ref1);
  if (source === null || source !== sourceOf(b, ref2)) return 'unknown';
  return ref1 === ref2 ? 'same' : 'different';
}
