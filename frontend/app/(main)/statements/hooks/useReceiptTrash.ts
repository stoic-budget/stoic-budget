import { useCallback, useEffect, useState } from 'react';
import { setReceiptTrashCount } from '@/app/(main)/statements/components/receipt-trash/receipt-trash-count';
import type { ReceiptRestoreResult, ReceiptTrashPage } from '@/app/lib/contracts';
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
 * Each action reads the page again whether it worked or not (the ones before a
 * failure did happen); a restore can bring an expense back, so it refreshes every
 * figure too. A page whose last row went steps back.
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
      setReceiptTrashCount(next.total);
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

  useEffect(() => () => setReceiptTrashCount(0), []);

  /** One at a time; `onResult` gets each answer as it comes, so a failure later on loses none. */
  const restoreMany = async (
    ids: readonly string[],
    onResult: (r: ReceiptRestoreResult) => void,
  ) => {
    try {
      for (const id of ids) onResult(await restoreReceipt(id));
    } finally {
      invalidateFinancialData();
      await load(page);
    }
  };

  const purgeMany = async (ids: readonly string[]) => {
    try {
      for (const id of ids) await purgeReceipt(id);
    } finally {
      await load(page);
    }
  };

  /** Answers how many went. */
  const empty = async () => {
    try {
      return await emptyReceiptTrash();
    } finally {
      setPage(1);
      await load(1);
    }
  };

  return { data, loading, failed, page, setPage, restoreMany, purgeMany, empty };
}
