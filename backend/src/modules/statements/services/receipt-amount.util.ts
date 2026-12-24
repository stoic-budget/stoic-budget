export function normalizePositiveAmount(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/** A scanned receipt's issues, with `missing_amount` when no amount was read. */
export function receiptIssuesOf(issues: string[] | undefined, amount: number | null): string[] {
  return [...(issues ?? []), ...(amount === null ? ['missing_amount'] : [])];
}
