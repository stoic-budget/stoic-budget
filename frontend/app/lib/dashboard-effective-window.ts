export function resolveDashboardEffectivePeriod(
  effectiveSince?: string | null,
  effectiveEndDate?: string | null,
): string | null {
  if (!(effectiveSince && effectiveEndDate)) {
    return null;
  }

  return `${effectiveSince} - ${effectiveEndDate}`;
}
