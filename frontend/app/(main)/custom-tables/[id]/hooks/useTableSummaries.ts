'use client';

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import apiClient from '@/app/lib/api';
import { getApiErrorMessage } from '@/app/lib/api-error';
import type { MissingRate } from '@/app/lib/contracts';
import { apiQueryDecoded, type ContractInput } from '@/app/lib/query-fn-schema';

export interface SummaryItem {
  id: string;
  title: string;
  expression: string;
  resultType: 'number' | 'text' | 'boolean' | 'date';
  value: number | string | boolean | null;
  error: string | null;
  /** A number over money in several currencies, converted to this currency at today's rate (#648). */
  currency?: string;
  convertedAtTodayRate?: boolean;
  /** The currencies left out of it for want of a rate. */
  missingRates?: readonly string[];
  missing?: MissingRate[];
}

export interface SummaryInput {
  id?: string;
  title: string;
  expression: string;
}

interface UseTableSummariesParams {
  tableId: string | null;
  isAuthenticated: boolean;
  /** Bumped when rows change so the values stay current. */
  refreshToken: number;
  messages: { loadFailed: string; saveFailed: string };
}

/** Table-wide formulas under the grid: `SUM([income]) - SUM([expense])` and the like. */
export function useTableSummaries({
  tableId,
  isAuthenticated,
  refreshToken,
  messages,
}: UseTableSummariesParams) {
  const [items, setItems] = useState<SummaryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!(tableId && isAuthenticated)) {
      return;
    }
    setLoading(true);
    await (async () => {
      const { items, missingRates } = await apiQueryDecoded({
        url: `/custom-tables/${tableId}/summaries`,
        contract: 'CustomTableSummaries',
      });
      setItems(items.map(item => (item.convertedAtTodayRate ? { ...item, missingRates } : item)));
    })()
      .catch(async error => {
        console.error('Failed to load summaries:', error);
        toast.error(getApiErrorMessage(error, messages.loadFailed));
      })
      .finally(async () => setLoading(false));
  }, [tableId, isAuthenticated, messages.loadFailed]);

  useEffect(() => {
    void load();
  }, [load, refreshToken]);

  const save = useCallback(
    async (next: SummaryInput[]): Promise<boolean> => {
      if (!tableId) {
        return false;
      }
      setSaving(true);
      return (async () => {
        await apiClient.patch(`/custom-tables/${tableId}/view-settings/summaries`, {
          summaries: next,
        } satisfies ContractInput<'UpdateCustomTableSummariesBody'>);
        await load();
        return true;
      })()
        .catch(async error => {
          console.error('Failed to save summaries:', error);
          toast.error(getApiErrorMessage(error, messages.saveFailed));
          return false;
        })
        .finally(async () => setSaving(false));
    },
    [tableId, load, messages.saveFailed],
  );

  const upsert = useCallback(
    (input: SummaryInput) =>
      // Only what is stored goes back: the body is refused with the computed
      // value, currency or error of a loaded summary in it.
      save(
        input.id && items.some(item => item.id === input.id)
          ? items.map(({ id, title, expression }) =>
              id === input.id ? input : { id, title, expression },
            )
          : [...items.map(({ id, title, expression }) => ({ id, title, expression })), input],
      ),
    [items, save],
  );

  const remove = useCallback(
    (id: string) =>
      save(
        items
          .filter(item => item.id !== id)
          .map(({ id: itemId, title, expression }) => ({ id: itemId, title, expression })),
      ),
    [items, save],
  );

  return { items, loading, saving, upsert, remove };
}
