'use client';
import { useEffect, useEffectEvent, useState } from 'react';
import { useIntlayer } from '@/app/i18n';
import { getApiErrorMessage, getApiErrorStatus } from '@/app/lib/api-error';
import type { SharedFileAccess } from '@/app/lib/contracts';
import { checkContract } from '@/app/lib/query-fn-schema';
import api from '../../lib/api';
import { blobOf } from '../../lib/blob-of';

/** The link's password goes in a header, never the URL: query strings end up in logs. */
const sharePasswordHeaders = (password?: string): Record<string, string> =>
  password ? { 'x-share-password': password } : {};

const errorCodeOf = (err: unknown): string | undefined =>
  (err as { response?: { data?: { error?: { code?: string } } } })?.response?.data?.error?.code;

/**
 * Opening a shared file link signed out: the file, the password it may ask
 * for, and its download. A wrong password says so, apart from a missing one.
 */
export function useSharedFile(token: string) {
  const t = useIntlayer('sharedFilePage');
  const [access, setAccess] = useState<SharedFileAccess | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [needsPassword, setNeedsPassword] = useState(false);

  const loadSharedFile = async (pwd?: string): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const response = await api.get(`/storage/shared/${token}`, {
        headers: sharePasswordHeaders(pwd),
      });
      setAccess(await checkContract('SharedFileAccess', response.data, '/storage/shared/:token'));
      setNeedsPassword(false);
    } catch (err) {
      if (getApiErrorStatus(err) === 401) {
        setNeedsPassword(true);
        setError(
          errorCodeOf(err) === 'STORAGE_PASSWORD_INVALID'
            ? t.errors.passwordInvalid.value
            : t.errors.passwordRequired.value,
        );
      } else {
        setError(getApiErrorMessage(err, t.errors.loadFailed.value));
      }
    } finally {
      setLoading(false);
    }
  };

  const loadForToken = useEffectEvent(() => {
    void loadSharedFile();
  });
  useEffect(() => {
    loadForToken();
  }, [token]);

  const submitPassword = (): void => {
    void loadSharedFile(password);
  };

  const download = async (): Promise<void> => {
    if (!access) return;

    await (async () => {
      const response = await api.get(`/storage/shared/${token}/download`, {
        headers: sharePasswordHeaders(password),
        responseType: 'blob',
      });

      const url = window.URL.createObjectURL(new Blob([blobOf(response)]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', access.statement.fileName);
      document.body.appendChild(link);
      link.click();
      link.remove();
    })().catch(async error => {
      console.error('Failed to download file:', error);
    });
  };

  return { access, loading, error, needsPassword, password, setPassword, submitPassword, download };
}
