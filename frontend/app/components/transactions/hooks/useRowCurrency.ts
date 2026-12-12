import { useCallback } from 'react';
import { useWorkspace } from '@/app/contexts/WorkspaceContext';
import { FALLBACK_CURRENCY, rowCurrency } from '@/app/lib/currency';

/** The workspace's currency, before the workspace is known the app's default. */
export function useWorkspaceCurrency(): string {
  const { currentWorkspace } = useWorkspace();
  return currentWorkspace?.currency?.toUpperCase() || FALLBACK_CURRENCY;
}

/** A row's currency: its own code, else the workspace's, which is how the server counts it. */
export function useRowCurrency(): (code: string | null | undefined) => string {
  const own = useWorkspaceCurrency();
  return useCallback(code => rowCurrency(code, own), [own]);
}
