import { useEffect, useState } from 'react';
import { isScanFile } from '@/app/lib/statement-expense-drawer';

/**
 * While `enabled`, the whole window takes a dropped receipt: the drawer is modal, so a
 * file that misses the dashed zone would otherwise be opened by the browser in a new tab.
 * Returns whether a file is being dragged over the window, to light up the drop zone.
 */
export function useWindowFileDrop(enabled: boolean, onFiles: (files: File[]) => void): boolean {
  const [dragActive, setDragActive] = useState(false);
  useEffect(() => {
    if (!enabled) {
      setDragActive(false);
      return;
    }
    // An import dialog opened from the drawer's footer links takes its own files; only
    // keep the browser from opening one dropped beside its zone.
    const overDialog = (event: DragEvent): boolean =>
      event.target instanceof Element && event.target.closest('.MuiDialog-root') !== null;
    const handleDragOver = (event: DragEvent): void => {
      if (!event.dataTransfer?.types.includes('Files')) {
        return;
      }
      event.preventDefault();
      setDragActive(!overDialog(event));
    };
    const handleDragLeave = (event: DragEvent): void => {
      // relatedTarget is null only when the pointer leaves the window.
      if (event.relatedTarget === null) {
        setDragActive(false);
      }
    };
    const handleDrop = (event: DragEvent): void => {
      event.preventDefault();
      setDragActive(false);
      if (overDialog(event)) {
        return;
      }
      // Same types the "Choose files" picker accepts.
      const receipts = Array.from(event.dataTransfer?.files ?? []).filter(isScanFile);
      if (receipts.length > 0) {
        onFiles(receipts);
      }
    };
    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('dragleave', handleDragLeave);
    window.addEventListener('drop', handleDrop);
    return () => {
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('dragleave', handleDragLeave);
      window.removeEventListener('drop', handleDrop);
    };
  }, [enabled, onFiles]);
  return dragActive;
}
