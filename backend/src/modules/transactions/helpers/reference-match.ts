/** A row's bank reference (FITID, CAMT AcctSvcrRef, a CSV transaction ID) and where it came from. */
export interface ReferenceSide {
  reference?: string | null;
  /** The kind of file the row came from (`ofx`, `csv`, …); null when unknown. */
  fileType?: string | null;
}

/**
 * `same`: the bank gave both rows one reference, so they are one payment.
 * `different`: the same kind of file gave them two references, so they are two
 * payments however alike (two coffees at one price). `unknown`: a side has no
 * reference, or the two come from different sources (a PDF check number and a
 * CSV transaction ID of one payment differ without saying anything).
 */
export type ReferenceVerdict = 'same' | 'different' | 'unknown';

/** Bank-sync rows carry `<account uuid>:<provider id>`; the prefix is part of their source. */
const PROVIDER_KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:/i;

const normalize = (value: string | null | undefined): string =>
  (value ?? '').replace(/\s+/g, '').toUpperCase();

const sourceOf = (side: ReferenceSide, reference: string): string | null => {
  const provider = PROVIDER_KEY.exec(reference)?.[0];
  if (provider) return `sync:${provider.toUpperCase()}`;
  return side.fileType ?? null;
};

export function compareReferences(a: ReferenceSide, b: ReferenceSide): ReferenceVerdict {
  const ref1 = normalize(a.reference);
  const ref2 = normalize(b.reference);
  if (!(ref1 && ref2)) return 'unknown';
  if (ref1 === ref2) return 'same';
  const source1 = sourceOf(a, ref1);
  return source1 !== null && source1 === sourceOf(b, ref2) ? 'different' : 'unknown';
}
