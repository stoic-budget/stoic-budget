import { getApiErrorMessage } from '@/app/lib/api-error';

/**
 * Why a Members action failed: the server's reason by its code, in the reader's
 * language (a handover another one beat, #1877). With no error body (offline, a bare
 * 502) the screen's own words, never axios's "Network Error".
 */
export const getApiMessage = (err: unknown, fallback: string): string =>
  (err as { response?: { data?: { error?: unknown } } } | null)?.response?.data?.error
    ? getApiErrorMessage(err, fallback)
    : fallback;
