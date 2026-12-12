/**
 * Whether an answer says the session is no good. Only 401 and 403 do: a timeout,
 * a dropped network or a 502 during an upgrade says nothing about it.
 */
export function isSessionRefused(error: unknown): boolean {
  const status = (error as { response?: { status?: number } } | null)?.response?.status;
  return status === 401 || status === 403;
}
