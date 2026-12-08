import { getApiErrorMessage, getApiErrorStatus } from '@/app/lib/api-error';

/**
 * Доменный словарь страницы: дубликат адреса пользователь может исправить сам;
 * `refused` — сервер отказал по существу (пересечение с другим кошельком, лимит
 * ключей), его текст показывается у поля.
 */
export type CryptoError = 'duplicate' | 'failed' | 'refused' | null;

const REFUSALS = ['CRYPTO_ADDRESS_OVERLAPS_WALLET', 'CRYPTO_EXTENDED_KEY_LIMIT'];

const isRefusal = (error: unknown): boolean => {
  const code = (error as { response?: { data?: { error?: { code?: string } } } } | null)?.response
    ?.data?.error?.code;
  return code !== undefined && REFUSALS.includes(code);
};

export function resolveConnectError(error: unknown): CryptoError {
  if (!error) return null;
  if (isRefusal(error)) return 'refused';
  return getApiErrorStatus(error) === 409 ? 'duplicate' : 'failed';
}

export const connectRefusalMessage = (error: unknown): string | null =>
  isRefusal(error) ? getApiErrorMessage(error) : null;
