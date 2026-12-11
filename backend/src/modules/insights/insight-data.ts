type Data = Record<string, unknown> | null;

/** A refresh rewrites an insight's data; that it already went to Telegram stays. */
export function refreshedData(previous: Data | undefined, next: Data | undefined): Data {
  const telegramSentAt = previous?.telegramSentAt;
  return telegramSentAt ? { ...next, telegramSentAt } : (next ?? null);
}

/** Postgres 23505: another insert took the active row's unique slot first. */
export const isUniqueViolation = (error: unknown): boolean =>
  (error as { code?: string; driverError?: { code?: string } })?.code === '23505' ||
  (error as { driverError?: { code?: string } })?.driverError?.code === '23505';
