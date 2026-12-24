import { type Dispatch, type SetStateAction, useCallback } from 'react';
import toast from 'react-hot-toast';
import { useIntlayer } from '@/app/i18n';
import apiClient, { type ReceiptRecord } from '@/app/lib/api';
import { invalidateDocumentLists } from '@/app/lib/invalidate-document-lists';
import type { ContractInput } from '@/app/lib/query-fn-schema';

/**
 * "Date is right" on a date that reads both ways: kept on the receipt, so its
 * note goes away here and in Review.
 */
export function useConfirmReceiptDate(
  receipt: ReceiptRecord | null,
  setReceipt: Dispatch<SetStateAction<ReceiptRecord | null>>,
): (date: string) => Promise<void> {
  const t = useIntlayer('receiptDocumentPage');
  return useCallback(
    async (date: string) => {
      if (!receipt) {
        return;
      }
      try {
        await apiClient.patch(`/receipts/${receipt.id}`, {
          parsedData: { dateOrderConfirmed: date },
        } satisfies ContractInput<'UpdateReceiptBody'>);
      } catch {
        toast.error(t.autosaveFailed.value);
        return;
      }
      invalidateDocumentLists();
      setReceipt(current =>
        current
          ? { ...current, parsedData: { ...current.parsedData, dateOrderConfirmed: date } }
          : current,
      );
    },
    [receipt, setReceipt, t],
  );
}
