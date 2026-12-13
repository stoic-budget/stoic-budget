'use client';

import { useQuery } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { passkeysApi } from '@/app/lib/passkeys-api';

const DEAD_LINK_CODE = 'AUTH_RESET_LINK_INVALID';

/**
 * The passkeys of the account the reset link belongs to. A dead link answers
 * the same error the reset gives: the page says so instead of its form. Any
 * other failure lists nothing and leaves the submit to report it.
 */
export function useResetPasskeys(token: string | null) {
  const query = useQuery({
    queryKey: ['auth', 'reset-password', 'passkeys', token],
    queryFn: () => passkeysApi.listForReset(token ?? ''),
    enabled: Boolean(token),
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
  });
  return {
    passkeys: query.data ?? [],
    deadLinkError:
      isAxiosError(query.error) && query.error.response?.data?.error?.code === DEAD_LINK_CODE
        ? query.error
        : null,
  };
}
