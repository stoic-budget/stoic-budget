import toast from 'react-hot-toast';
import { copyText } from '@/app/lib/copy-text';

/** The key is shown once: the dialog closes only when it is on the clipboard. */
export function copyAndClose(key: string, copiedText: string, close: () => void): void {
  void copyText(key, () => {
    toast.success(copiedText);
    close();
  });
}
