'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import apiClient from '@/app/lib/api';
import { type ContractInput, checkContract } from '@/app/lib/query-fn-schema';

const DEBOUNCE_MS = 300;

/**
 * What the report would hold with these parameters, rebuilt as they change.
 * `null` asks for nothing: a template without an on-screen preview.
 */
export function useReportPreview(body: ContractInput<'GenerateReportBody'> | null) {
  const workspaceId = useWorkspaceId();
  const wanted = body ? JSON.stringify(body) : '';
  const [debounced, setDebounced] = useState(wanted);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(wanted), DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [wanted]);

  const query = useQuery({
    queryKey: ['reports', workspaceId, 'template-preview', debounced],
    queryFn: async ({ signal }) => {
      const response = await apiClient.post('/reports/preview', JSON.parse(debounced), { signal });
      return checkContract('ReportPreview', response.data, '/reports/preview');
    },
    enabled: Boolean(debounced && workspaceId),
    placeholderData: keepPreviousData,
    retry: false,
  });

  return {
    preview: query.data ?? null,
    loading: query.isFetching || wanted !== debounced,
    /** The refusal itself, so the reader can be told why. */
    error: query.error,
  };
}
