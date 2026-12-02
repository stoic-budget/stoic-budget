import { createHash } from 'crypto';
import { comparedDecimals } from './money.util';

interface FingerprintInput {
  workspaceId: string;
  accountNumber: string;
  date: Date | string;
  amount: number;
  currency: string;
  direction: 'debit' | 'credit';
  merchant: string;
}

/**
 * Generates a deterministic SHA-256 fingerprint for a transaction.
 * Used for duplicate detection across import sessions.
 *
 * @param input Transaction fingerprint input data
 * @returns First 32 characters of SHA-256 hash (hex string)
 */
export function generateTransactionFingerprint(input: FingerprintInput): string {
  // Normalize date to YYYY-MM-DD format
  const dateStr =
    typeof input.date === 'string'
      ? input.date.split('T')[0]
      : input.date.toISOString().split('T')[0];

  // To the cent, or to the fils for a three-decimal currency (#1139): every
  // two-decimal fingerprint stays as it was stored.
  const amountStr = Number(input.amount).toFixed(comparedDecimals(input.currency));

  // Normalize merchant: lowercase, trim whitespace, take first 50 chars
  const merchantStr = input.merchant.toLowerCase().trim().substring(0, 50);

  // Normalize currency: uppercase
  const currencyStr = input.currency.toUpperCase();

  // Create deterministic string for hashing
  const fingerprintData = [
    input.workspaceId,
    input.accountNumber,
    dateStr,
    amountStr,
    currencyStr,
    input.direction,
    merchantStr,
  ].join('|');

  // Generate SHA-256 hash and return first 32 characters
  const hash = createHash('sha256').update(fingerprintData).digest('hex');
  return hash.substring(0, 32);
}

/**
 * Normalizes a string for fingerprint generation.
 * Removes extra whitespace, converts to lowercase.
 *
 * @param str String to normalize
 * @returns Normalized string
 */
export function normalizeForFingerprint(str: string): string {
  return str.toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * The fingerprint of the n-th identical row of one file (n from 2): two coffees
 * of 3.50 on the same day are two payments, not one printed twice. Uploading
 * the same file again yields the same numbers, so both are still recognised.
 */
export function occurrenceFingerprint(fingerprint: string, occurrence: number): string {
  if (occurrence < 2) {
    return fingerprint;
  }
  return createHash('sha256').update(`${fingerprint}#${occurrence}`).digest('hex').substring(0, 32);
}

/** Gives the second and later identical rows of one file their own fingerprints, in place. */
export function numberRepeats(rows: Array<{ fingerprint?: string | null }>): void {
  const occurrences = new Map<string, number>();
  for (const row of rows) {
    if (row.fingerprint) {
      const occurrence = (occurrences.get(row.fingerprint) ?? 0) + 1;
      occurrences.set(row.fingerprint, occurrence);
      row.fingerprint = occurrenceFingerprint(row.fingerprint, occurrence);
    }
  }
}

/** More repeats of one payment than any statement prints; past it a row keeps no fingerprint. */
const MAX_OCCURRENCE = 50;

/** A counted row holding one occurrence of a fingerprint. */
export interface OccurrenceHolder {
  id: string;
  fingerprint: string | null;
  documentNumber: string | null;
}

/** Every occurrence fingerprint of `base`, the first one first. */
export function occurrencesOf(base: string): string[] {
  return Array.from({ length: MAX_OCCURRENCE }, (_, index) =>
    occurrenceFingerprint(base, index + 1),
  );
}

/** How a new row relates to a counted row holding an occurrence of its fingerprint. */
export interface RepeatJudge {
  /** The same payment by its own id (a provider row pulled again): always its duplicate. */
  isSame: (holder: OccurrenceHolder) => boolean;
  /** Another payment, however alike (another provider id of the account): passed over. */
  isOther: (holder: OccurrenceHolder) => boolean;
}

/**
 * Where a row lands among the counted rows holding occurrences of its
 * fingerprint. A holder with the row's own id makes it that holder's
 * duplicate, wherever it sits. Otherwise a holder that is another payment is
 * passed over, so the row takes the next free occurrence: the one a statement
 * printing both rows would give it; the first other holder is this payment
 * stored before (an uploaded statement's row), and the row becomes its
 * duplicate. `taken` are occurrences other new rows already hold.
 */
export function placeAmongRepeats(
  base: string,
  holders: OccurrenceHolder[],
  judge: RepeatJudge,
  taken: ReadonlySet<string> = new Set(),
): { fingerprint: string | null; duplicateOfId: string | null } {
  const byFingerprint = new Map(holders.map(holder => [holder.fingerprint, holder]));
  const occurrences = occurrencesOf(base);
  const same = occurrences
    .map(fingerprint => byFingerprint.get(fingerprint))
    .find(holder => holder && judge.isSame(holder));
  if (same) return { fingerprint: same.fingerprint, duplicateOfId: same.id };
  for (const fingerprint of occurrences) {
    if (taken.has(fingerprint)) continue;
    const holder = byFingerprint.get(fingerprint);
    if (!holder) return { fingerprint, duplicateOfId: null };
    if (!judge.isOther(holder)) return { fingerprint, duplicateOfId: holder.id };
  }
  return { fingerprint: null, duplicateOfId: null };
}
