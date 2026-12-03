'use client';

import { useEffect } from 'react';
import { useIntlayer } from '@/app/i18n';
import {
  setFilesTrashCount,
  useFilesTrashCount,
  useReceiptTrashCount,
} from './receipt-trash-count';

/**
 * Tells the Receipts section how many files are in the trash, and whether the
 * files' own search and buttons should step aside: with no files and receipts
 * listed, they would be a second set of controls for nothing.
 */
export function useHideFilesToolbar(files: number): boolean {
  useEffect(() => {
    setFilesTrashCount(files);
    return () => setFilesTrashCount(0);
  }, [files]);
  return useReceiptTrashCount() > 0 && files === 0;
}

/** "Files", above the files' controls, only when receipts are listed above too: two sets of buttons need two names. */
export function TrashFilesHeading() {
  const t = useIntlayer('receiptTrash');
  const receipts = useReceiptTrashCount();
  const files = useFilesTrashCount();
  if (receipts === 0 || files === 0) return null;
  return <h2 className="seneca-receipt-trash__files-title">{String(t.filesTitle.value)}</h2>;
}
