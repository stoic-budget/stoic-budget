/**
 * `duplicateMatchType` of a row the person had already approved when a payment booked by hand was
 * found to repeat it. Flagged, it waits for an answer in Review like any suspected repeat.
 */
export const APPROVED_COPY = 'payment_copy';

/** For `isVerified` in an update that counts a flagged row again: it was approved, and stays so. */
export const approvalKept = (): string =>
  `"is_verified" OR coalesce("duplicate_match_type", '') LIKE '%${APPROVED_COPY}'`;
