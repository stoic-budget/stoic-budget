import { getApiErrorMessage } from '@/app/lib/api-error';

/**
 * Whether the server refused the request with its own reason: a 4xx carrying
 * an error. A 5xx carries one too, but only a generic text, not a reason.
 */
const refusedByServer = (error: unknown): boolean => {
  const response = (error as { response?: { status?: number; data?: { error?: unknown } } } | null)
    ?.response;
  const status = response?.status ?? 0;
  return status >= 400 && status < 500 && Boolean(response?.data?.error);
};

/** The server's reason when it refused, `fallback` otherwise. */
export const refusalText = (error: unknown, fallback: string): string =>
  refusedByServer(error) ? getApiErrorMessage(error, fallback) : fallback;
