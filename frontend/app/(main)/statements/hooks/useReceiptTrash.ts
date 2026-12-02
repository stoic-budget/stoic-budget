import { useCallback, useEffect, useState } from 'react';
import type { ReceiptTrashPage } from '@/app/lib/contracts';
import { invalidateFinancialData } from '@/app/lib/invalidate-document-lists';
import {
  emptyReceiptTrash,
  fetchReceiptTrash,
  purgeReceipt,
  restoreReceipt,
} from '@/app/lib/receipt-trash-api';

export const RECEIPT_TRASH_PAGE_SIZE = 30;

/**
 * The receipts in the trash, a page at a time, and what can be done with them.
 * A restore can bring an expense back, so it refreshes every figure; the page
 * is read again after each change, and steps back when its last row went.
 */
export function useReceiptTrash() {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ReceiptTrashPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async (wanted: number) => {
    setLoading(true);
    try {
      const offset = (wanted - 1) * RECEIPT_TRASH_PAGE_SIZE;
      const next = await fetchReceiptTrash(RECEIPT_TRASH_PAGE_SIZE, offset);
      if (next.receipts.length === 0 && wanted > 1) {
        setPage(wanted - 1);
        return;
      }
      setData(next);
      setFailed(false);
    } catch (error) {
      console.error('Failed to load trashed receipts:', error);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(page);
  }, [load, page]);

  const restore = async (id: string) => {
    const result = await restoreReceipt(id);
    invalidateFinancialData();
    await load(page);
    return result;
  };

  const purge = async (ids: readonly string[]) => {
    for (const id of ids) await purgeReceipt(id);
    await load(page);
  };

  const empty = async () => {
    await emptyReceiptTrash();
    setPage(1);
    await load(1);
  };

  return { data, loading, failed, page, setPage, restore, purge, empty };
}
