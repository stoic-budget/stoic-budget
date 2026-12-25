import axios, { type AxiosInstance, type AxiosRequestConfig, type AxiosResponse } from 'axios';
import toast from 'react-hot-toast';
import type {
  PlaceSuggestions as ContractPlaceSuggestions,
  ReceiptLocationSource as ContractReceiptLocationSource,
  ReceiptPlace as ContractReceiptPlace,
  ReceiptRecord as ContractReceiptRecord,
  ReceiptSplitSuggestion as ContractReceiptSplitSuggestion,
  ReceiptTransactionMatch as ContractReceiptTransactionMatch,
  ReceiptApproval,
  ReceiptListPage,
  ReceiptRecordUpdate,
  ReceiptSplitResult,
  ReceiptTransactionMatches,
  ReceiptUploadResult,
} from '@/app/lib/contracts';
import { apiQueryDecoded, type ContractInput, checkContract } from '@/app/lib/query-fn-schema';
import { getApiErrorMessage, isReadOnlyError } from './api-error';
import { CSRF_HEADER, clearCsrfCookie, getCsrfHeaders, getCsrfToken } from './csrf';
import { withMultipartBody } from './multipart-request';
import { clearOpenWorkspaceId, markOpenWorkspaceLost, readOpenWorkspaceId } from './open-workspace';

export { tabWorkspace } from './open-workspace';

import { isPublicPath } from './public-paths';
import { getQueryClient } from './query-client';
import { isSessionRefused } from './session-refused';

export const apiBaseUrl =
  process.env.NEXT_PUBLIC_API_URL ||
  (process.env.NODE_ENV === 'development' ? 'http://localhost:3001/api/v1' : '/api/v1');

const rawClient = axios.create({
  baseURL: apiBaseUrl,
  headers: {
    'Content-Type': 'application/json',
  },
  withCredentials: true,
});

/** An answer whose shape no contract has vouched for yet. */
export type UncheckedResponse = AxiosResponse<unknown>;

/**
 * The API client as the app sees it. Every answer is `unknown` until a
 * contract says what it is (`checkContract`, `apiQueryDecoded`): a type
 * argument on `get<T>()` would only assert a shape nobody checked, so the
 * methods take none.
 */
export interface ApiClient {
  get(url: string, config?: AxiosRequestConfig): Promise<UncheckedResponse>;
  delete(url: string, config?: AxiosRequestConfig): Promise<UncheckedResponse>;
  post(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<UncheckedResponse>;
  put(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<UncheckedResponse>;
  patch(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<UncheckedResponse>;
  defaults: AxiosInstance['defaults'];
}

const apiClient: ApiClient = rawClient;

// Request interceptor for workspace context and CSRF.
// Authentication itself rides on httpOnly cookies (withCredentials above), so
// no token is read here — there is nothing in JS reach for an XSS to steal.
rawClient.interceptors.request.use(
  config => {
    const csrfToken = getCsrfToken();
    if (csrfToken) {
      config.headers[CSRF_HEADER] = csrfToken;
    }

    // Add workspace context header, unless the caller picked a workspace itself
    // (an upload pinned to where it started, a per-workspace analytics fetch).
    const workspaceId = readOpenWorkspaceId();
    if (workspaceId && !config.headers.has('X-Workspace-Id')) {
      config.headers['X-Workspace-Id'] = workspaceId;
    }

    return withMultipartBody(config);
  },
  error => {
    return Promise.reject(error);
  },
);

async function handleForbiddenError(error: unknown): Promise<never> {
  clearOpenWorkspaceId();
  // The workspaces page says why the person landed there (#1786).
  markOpenWorkspaceLost();
  window.location.href = '/workspaces';
  return Promise.reject(error);
}

async function requestNewAccessToken(): Promise<void> {
  // Оба токена живут в httpOnly-куках: браузер отправляет refresh-куку сам, а
  // бэкенд перезаписывает обе куки в ответе. Читать и хранить тут нечего.
  await axios.post(
    `${apiBaseUrl}/auth/refresh`,
    {},
    { withCredentials: true, headers: { ...getCsrfHeaders() } },
  );
}

/**
 * Tabs share the refresh cookie, and the backend rotates it on every use: two
 * tabs refreshing at once would present the same token and the one that lost
 * the race would be logged out. A Web Lock makes tabs take turns, so the second
 * presents the cookie the first has just received. Where the API is missing,
 * the in-tab single flight below still holds.
 */
const REFRESH_LOCK_NAME = 'seneca-auth-refresh';

function refreshAcrossTabs(): Promise<void> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  // lib.dom types the lock's result as the callback's own promise; at runtime it is unwrapped.
  return locks
    ? locks.request(REFRESH_LOCK_NAME, () => requestNewAccessToken()).then(() => undefined)
    : requestNewAccessToken();
}

let refreshInFlight: Promise<void> | null = null;

/**
 * Все параллельные 401 ждут один рефреш: бэкенд ротирует refresh-токен, и второй
 * одновременный рефреш предъявил бы уже отозванный токен и разлогинил пользователя.
 *
 * Флаг сбрасывается внутри колбэков then, то есть после того, как бэкенд перезаписал куки:
 * сброс раньше оставил бы окно, в котором следующий вызов предъявил бы старую refresh-куку.
 * Обе ветки сбрасывают его — иначе один сетевой сбой навсегда отравил бы рефреш во вкладке.
 * Без `finally`: React Compiler пропускает код с finally, и кодовая база держится промис-цепочек.
 */
function getFreshAccessToken(): Promise<void> {
  refreshInFlight ??= refreshAcrossTabs().then(
    () => {
      refreshInFlight = null;
    },
    (error: unknown) => {
      refreshInFlight = null;
      throw error;
    },
  );
  return refreshInFlight;
}

async function refreshAccessToken(originalRequest: Record<string, unknown>): Promise<unknown> {
  await getFreshAccessToken();
  // The refreshed cookies are already on the jar; the retry just needs the
  // CSRF header re-read, since /auth/refresh rotates that value too.
  const csrfToken = getCsrfToken();
  if (csrfToken) {
    (originalRequest.headers as Record<string, string>)[CSRF_HEADER] = csrfToken;
  }
  return rawClient(originalRequest);
}

// Sign-in answers: a 401 there is a wrong password or passkey, not an expired session.
const AUTH_RETRY_EXCLUDED_PATHS = new Set([
  '/auth/login',
  '/auth/register',
  '/auth/refresh',
  '/auth/oidc/complete',
  '/auth/passkey-login',
]);

// Public share answers (a shared file, table or invoice): a 401 there asks for
// the link's password, it never means the visitor's session ran out.
const AUTH_RETRY_EXCLUDED_PREFIXES = ['/storage/shared/', '/public/'];

function isAuthRetryExcludedRequest(originalRequest: Record<string, unknown>): boolean {
  const url = typeof originalRequest.url === 'string' ? originalRequest.url : '';
  let path: string;
  try {
    path = new URL(url, apiBaseUrl).pathname.replace(/\/api\/v1/, '');
  } catch {
    path = url.split('?')[0] ?? url;
  }
  return (
    AUTH_RETRY_EXCLUDED_PATHS.has(path) ||
    AUTH_RETRY_EXCLUDED_PREFIXES.some(prefix => path.startsWith(prefix))
  );
}

/**
 * The caller is no longer a member of the open workspace (removed, or the
 * workspace is gone): the one refusal that sends them back to the list. A
 * missing permission or a read-only version is refused too, but the workspace
 * stays theirs. The error filter answers `{ error: { code, message } }`.
 */
function isForbiddenWorkspaceError(error: Record<string, unknown>): boolean {
  const response = error.response as
    | { status?: number; data?: { error?: { code?: unknown } } }
    | undefined;
  if (response?.status !== 403 || response.data?.error?.code !== 'WORKSPACE_NOT_A_MEMBER') {
    return false;
  }
  // A request pinned to another workspace (analytics over all of them) says
  // nothing about the one that is open.
  const headers = (error.config as { headers?: Record<string, unknown> } | undefined)?.headers;
  const asked = headers?.['X-Workspace-Id'] ?? headers?.['x-workspace-id'];
  return !asked || asked === readOpenWorkspaceId();
}

function isUnauthorizedRetryable(
  error: Record<string, unknown>,
  originalRequest: Record<string, unknown>,
): boolean {
  const response = error.response as { status?: number } | undefined;
  return (
    response?.status === 401 &&
    !originalRequest._retry &&
    !isAuthRetryExcludedRequest(originalRequest)
  );
}

/** One id, so repeated refusals replace the note instead of stacking copies. */
export const VERSION_READ_ONLY_TOAST_ID = 'version-read-only';

// Response interceptor for handling errors
rawClient.interceptors.response.use(
  response => response,
  async (error: unknown) => {
    const err = error as Record<string, unknown>;
    const originalRequest = err.config as Record<string, unknown>;

    // Inside a past version, or on a demo server, every write is refused. One
    // quiet note, not a lost-access reset: the workspace is still there.
    if (isReadOnlyError(error)) {
      toast(getApiErrorMessage(error), { id: VERSION_READ_ONLY_TOAST_ID });
      return Promise.reject(error);
    }

    if (isForbiddenWorkspaceError(err)) {
      return handleForbiddenError(error);
    }

    if (isUnauthorizedRetryable(err, originalRequest)) {
      originalRequest._retry = true;
      try {
        return await refreshAccessToken(originalRequest);
      } catch (refreshError) {
        // No verdict on the session (server restarting, no network): keep it.
        if (!isSessionRefused(refreshError)) return Promise.reject(refreshError);
        clearOpenWorkspaceId();
        // Обязательно: пока эта кука на месте, AuthProvider считает, что сессия
        // есть, снова зовёт /auth/me, снова получает 401 — и страница логина
        // перезагружается по кругу.
        clearCsrfCookie();
        // Редирект не мгновенный: запросы в полёте успели бы отрезолвиться
        // в кэш уже разлогиненного пользователя.
        getQueryClient().clear();
        // Signed-out visitors on register, password reset or an invite get a
        // 401 from any stray query; sending them to /login would break the page.
        if (!isPublicPath(window.location.pathname)) {
          window.location.href = '/login';
        }
        return Promise.reject(refreshError);
      }
    }

    return Promise.reject(error);
  },
);

// Receipt documents API: receipts of every source as the statements list shows them.
export const receiptDocumentsApi = {
  listReceipts: (params?: {
    status?: string;
    limit?: number;
    offset?: number;
    includeInvalid?: boolean;
    includeLinkedScans?: boolean;
    hasAmount?: boolean;
    categoryId?: string;
    subscription?: boolean;
  }): Promise<AxiosResponse> => apiClient.get('/receipts/documents', { params }),
};

export type ReceiptLocationSource = ContractReceiptLocationSource;

/** An OpenStreetMap place the user picked for a receipt. */
export type ReceiptPlace = ContractReceiptPlace;

export type PlaceSuggestions = ContractPlaceSuggestions;

export type PlaceCandidate = Extract<PlaceSuggestions, { needed: true }>['candidates'][number];

export type ReceiptTransactionMatch = ContractReceiptTransactionMatch;

export type ReceiptMatchCandidate = ReceiptTransactionMatches['data'][number];

export type ReceiptSplitSuggestion = ContractReceiptSplitSuggestion;

/** A receipt as `GET /receipts/:id` sends it. */
export type ReceiptRecord = ContractReceiptRecord;

/** What a receipt keeps of a structured e-invoice's XML (XRechnung, ZUGFeRD / Factur-X). */
export type { EInvoiceSummary } from '@/app/lib/contracts';

export type ReceiptListFilters = ContractInput<'ReceiptsQuery'>;

export type ReceiptListResponse = ReceiptListPage;

export const receiptsApi = {
  listReceipts: async (params?: ReceiptListFilters): Promise<ReceiptListResponse> => {
    const response = await apiClient.get('/receipts', { params });
    // The page has a `data` key: checked raw, not through apiQueryDecoded's unwrap.
    return checkContract('ReceiptListPage', response.data, '/receipts');
  },

  getReceipt: async (id: string): Promise<ReceiptRecord> => {
    return apiQueryDecoded({ url: `/receipts/${id}`, contract: 'ReceiptRecord' });
  },

  updateReceipt: async (
    id: string,
    data: ContractInput<'UpdateReceiptBody'>,
  ): Promise<ReceiptRecordUpdate> => {
    const response = await apiClient.patch(`/receipts/${id}`, data);
    return checkContract('ReceiptRecordUpdate', response.data, '/receipts/:id');
  },

  updateReceiptLocation: async (
    id: string,
    point: { latitude: number; longitude: number; place?: ReceiptPlace },
  ): Promise<ReceiptRecordUpdate> => {
    const response = await apiClient.patch(
      `/receipts/${id}/location`,
      point satisfies ContractInput<'UpdateReceiptLocationBody'>,
    );
    return checkContract('ReceiptRecordUpdate', response.data, '/receipts/:id/location');
  },

  /** Shops near a fix taken after a scan that had none; the body keeps the position out of URLs. */
  getPlaceSuggestions: async (fix: {
    statementId: string;
    latitude: number;
    longitude: number;
    accuracy: number;
  }): Promise<PlaceSuggestions> => {
    const response = await apiClient.post(
      '/receipts/place-suggestions',
      fix satisfies ContractInput<'PlaceSuggestionsBody'>,
    );
    return checkContract('PlaceSuggestions', response.data, '/receipts/place-suggestions');
  },

  resetReceiptLocation: async (id: string): Promise<ReceiptRecordUpdate> => {
    const response = await apiClient.delete(`/receipts/${id}/location`);
    return checkContract('ReceiptRecordUpdate', response.data, '/receipts/:id/location');
  },

  approveReceipt: async (
    id: string,
    options: { transactionId?: string | null } = {},
  ): Promise<ReceiptApproval> => {
    const response = await apiClient.post(
      `/receipts/${id}/approve`,
      options satisfies ContractInput<'ApproveReceiptBody'>,
    );
    return checkContract('ReceiptApproval', response.data, '/receipts/:id/approve');
  },

  transactionMatches: async (
    id: string,
  ): Promise<{ suggestion: ReceiptTransactionMatch | null; data: ReceiptMatchCandidate[] }> => {
    const response = await apiClient.get(`/receipts/${id}/transaction-matches`);
    return checkContract(
      'ReceiptTransactionMatches',
      response.data,
      '/receipts/:id/transaction-matches',
    );
  },

  splitSuggestion: async (id: string): Promise<ReceiptSplitSuggestion> => {
    return apiQueryDecoded({
      url: `/receipts/${id}/split-suggestion`,
      contract: 'ReceiptSplitSuggestion',
    });
  },

  /** `items`: the preview as the user corrected it; the receipt's lines with their categories. */
  splitByLineItems: async (
    id: string,
    items?: ReceiptSplitSuggestion['items'],
  ): Promise<ReceiptSplitResult> => {
    const body = (items ? { items } : {}) satisfies ContractInput<'ApplyReceiptSplitBody'>;
    const response = await apiClient.post(`/receipts/${id}/split`, body);
    return checkContract('ReceiptSplitResult', response.data, '/receipts/:id/split');
  },

  uploadReceipts: async (formData: FormData): Promise<ReceiptUploadResult> => {
    const response = await apiClient.post('/receipts/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return checkContract('ReceiptUploadResult', response.data, '/receipts/upload');
  },

  scanReceipt: async (file: File, language?: string): Promise<ReceiptRecordUpdate> => {
    const formData = new FormData();
    formData.append('file', file);

    if (language && language !== 'auto') {
      formData.append('language', language);
    }

    const response = await apiClient.post('/receipts/scan', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return checkContract('ReceiptRecordUpdate', response.data, '/receipts/scan');
  },
};

export const statementsApi = {
  exportZip: () => apiClient.get('/statements/export-zip', { responseType: 'blob' }),
};

export const api = apiClient;
export default apiClient;
