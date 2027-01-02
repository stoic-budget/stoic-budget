import type { AxiosError } from 'axios';
import { formatAmountLimit } from '@/app/lib/amount-limit';
import { AMOUNT_TOO_LARGE } from '@/app/lib/contracts/money/minor';
import { getCachedIntlayer } from '@/app/lib/locale-packs';
import { DEFAULT_LOCALE, readLocaleFromCookie } from './locale';

export interface ApiErrorResponse {
  error?: {
    code?: string;
    message?: string;
    params?: Record<string, string | number>;
    details?: unknown;
  };
  message?: string;
}

/**
 * Resolves a user-facing message for an API failure.
 *
 * Backend domain errors carry a machine-readable `code` and an English
 * `message`. We translate by code when the dictionary knows it, and fall back
 * to the backend's English text otherwise — so an untranslated code degrades
 * to readable English rather than to a generic placeholder. Without a
 * `fallback`, an error with no text of its own reads `apiErrors.fallback`.
 */
export function getApiErrorMessage(error: unknown, fallback?: string): string {
  if (isAxiosError(error)) {
    const apiError = error.response?.data?.error;

    return (
      translateErrorCode(shownCode(apiError), apiError?.params) ??
      apiError?.message ??
      error.response?.data?.message ??
      error.message ??
      fallback ??
      genericMessage()
    );
  }

  if (error instanceof Error) {
    return error.message;
  }

  return fallback ?? genericMessage();
}

/**
 * The translated reason for a refusal the server named by code, or `fallback`: never the
 * transport's own text ("Network Error") or an untranslated English server message.
 */
export function getTranslatedApiError(error: unknown, fallback: string): string {
  const apiError = isAxiosError(error) ? error.response?.data?.error : undefined;
  return translateErrorCode(shownCode(apiError), apiError?.params) ?? fallback;
}

/**
 * A figure past what any money column holds is stopped by the request schema (#1725):
 * `REQUEST_INVALID`, with the reason only in `details.issues`. Say that reason.
 */
const shownCode = (apiError: ApiErrorResponse['error']): string | undefined => {
  const issues = (apiError?.details as { issues?: unknown } | undefined)?.issues;
  const tooLarge =
    apiError?.code === 'REQUEST_INVALID' &&
    Array.isArray(issues) &&
    issues.some(issue => String(issue).endsWith(AMOUNT_TOO_LARGE));
  return tooLarge ? 'AMOUNT_TOO_LARGE_UNNAMED' : apiError?.code;
};

const genericMessage = (): string => translateErrorCode('fallback', undefined) ?? '';

/**
 * The reason the server gave, in the reader's language, or `fallback` when its
 * code has no translation: never the backend's English text or a transport
 * message. For a refusal the person reads as the app words it.
 */
export function translatedApiError(error: unknown, fallback: string): string {
  const apiError = isAxiosError(error) ? error.response?.data?.error : undefined;
  return translateErrorCode(apiError?.code, apiError?.params) ?? fallback;
}

/** `translatedApiError` for the first request of these that was refused. */
export function firstRefusal(results: PromiseSettledResult<unknown>[], fallback: string): string {
  const refused = results.find(result => result.status === 'rejected');
  return translatedApiError(refused?.reason, fallback);
}

/**
 * Dictionaries of backend error codes: apiErrors, then one per catalogue file in
 * backend/src/common/errors/codes (app/lib/api-errors/*.content.ts).
 */
const ERROR_DICTIONARIES = [
  'apiErrors',
  'apiErrorsCore',
  'apiErrorsAccounts',
  'apiErrorsDocuments',
  'apiErrorsAccounting',
  'apiErrorsIntegrations',
  'apiErrorsCustomTables',
] as const;

export function translateErrorCode(
  code: string | undefined,
  params: Record<string, string | number> | undefined,
): string | undefined {
  if (!code) {
    return undefined;
  }

  try {
    const locale = readLocaleFromCookie() ?? DEFAULT_LOCALE;
    const raw = ERROR_DICTIONARIES.map(key => {
      const dictionary = getCachedIntlayer(key as never, locale as never) as Record<
        string,
        { value?: unknown } | string | undefined
      >;
      const entry = dictionary[code];
      return typeof entry === 'string' ? entry : entry?.value;
    }).find(value => typeof value === 'string');
    // A missing dictionary yields a path-stringifying Proxy, not undefined —
    // only a genuine string may win over the backend's English message.
    const template = typeof raw === 'string' ? raw : undefined;

    return template && params ? interpolate(template, shownParams(code, params, locale)) : template;
  } catch {
    // An unknown key or a dictionary that failed to load must not mask the
    // original error — fall through to the backend's English message.
    return undefined;
  }
}

/** A too-large amount names its limit in the currency's own format, not the wire's digits (#1725). */
const shownParams = (
  code: string,
  params: Record<string, string | number>,
  locale: string,
): Record<string, string | number> =>
  code === 'AMOUNT_TOO_LARGE' && params.currency && params.max !== undefined
    ? {
        ...params,
        max: formatAmountLimit(Number(params.max), String(params.currency), locale),
      }
    : params;

const interpolate = (template: string, params: Record<string, string | number>): string =>
  template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => String(params[key] ?? ''));

/**
 * A failed `responseType: 'blob'` request carries its JSON error as a Blob, which
 * `getApiErrorMessage` cannot read: open it first, so the named currencies of a refused
 * export reach the user. Anything that is not a JSON error body is returned untouched.
 */
export async function readBlobError(error: unknown): Promise<unknown> {
  if (!(isAxiosError(error) && error.response?.data instanceof Blob)) {
    return error;
  }
  try {
    const parsed: unknown = JSON.parse(await error.response.data.text());
    if (typeof parsed === 'object' && parsed !== null) {
      error.response.data = parsed as ApiErrorResponse;
    }
  } catch {
    // Not JSON: the status message stays.
  }
  return error;
}

/** `getApiErrorMessage` for a failed `responseType: 'blob'` request. */
export async function getBlobApiErrorMessage(error: unknown, fallback?: string): Promise<string> {
  return getApiErrorMessage(await readBlobError(error), fallback);
}

/** The code of a refusal the server named, when it named one. */
export function getApiErrorCode(error: unknown): string | undefined {
  return isAxiosError(error) ? error.response?.data?.error?.code : undefined;
}

export function getApiErrorStatus(error: unknown): number | undefined {
  return isAxiosError(error) ? error.response?.status : undefined;
}

const READ_ONLY_CODES = new Set(['VERSION_READ_ONLY', 'DEMO_READ_ONLY']);

/**
 * A write refused because nothing here can change: the open workspace is a
 * past version, or the server is a read-only demo.
 */
export function isReadOnlyError(error: unknown): boolean {
  return (
    isAxiosError(error) &&
    error.response?.status === 403 &&
    READ_ONLY_CODES.has(error.response.data?.error?.code ?? '')
  );
}

function isAxiosError(error: unknown): error is AxiosError<ApiErrorResponse> {
  return (
    typeof error === 'object' &&
    error !== null &&
    'isAxiosError' in error &&
    (error as AxiosError).isAxiosError === true
  );
}
