import { getApiErrorMessage } from '@/app/lib/api-error';

/** The backend's error in the reader's language (its code translated), else the fallback. */
export function getErrorMessage({ error, fallback }: { error: unknown; fallback: string }): string {
  return getApiErrorMessage(error, fallback) || fallback;
}
