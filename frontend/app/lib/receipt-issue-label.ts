import { useIntlayer, useLocale } from '@/app/i18n';
import { fillNote, formatNoteDate, parseDateOrderNote } from '@/app/lib/receipt-date-note';

export type ReceiptIssueLabels = {
  missingAmount: string;
  missingDate: string;
  potentialDuplicate: string;
  pagesNotRead: string;
  pageUnreadable: string;
  notRead: string;
  moreThanOneReceipt: string;
};

const PAGES_NOT_READ = /^scan_pages_not_read:(\d+):(\d+)$/;
const PAGE_UNREADABLE = /^scan_page_unreadable:(\d+)$/;

const fill = (template: string, params: Record<string, string>) =>
  template.replace(/\{\{(\w+)\}\}/g, (_, name: string) => params[name] ?? '');

/** Whether an issue says what reading a scanned file left out. */
export const isReadingNote = (issue: string): boolean => issue.startsWith('scan_');

/**
 * The words for a receipt issue code in the reader's language. An issue that
 * is no known code (older free-text ones) is shown as it is.
 */
export function receiptIssueLabel(issue: string, labels: ReceiptIssueLabels): string {
  const pages = PAGES_NOT_READ.exec(issue);
  if (pages) {
    return fill(labels.pagesNotRead, { read: pages[1], total: pages[2] });
  }
  const unreadable = PAGE_UNREADABLE.exec(issue);
  if (unreadable) {
    return fill(labels.pageUnreadable, { page: unreadable[1] });
  }
  const fixed: Record<string, string> = {
    missing_amount: labels.missingAmount,
    missing_date: labels.missingDate,
    potential_duplicate: labels.potentialDuplicate,
    scan_not_read: labels.notRead,
    scan_more_than_one_receipt: labels.moreThanOneReceipt,
  };
  return fixed[issue] ?? issue;
}

/**
 * {@link receiptIssueLabel} with the labels of the current language, and a date
 * that reads both ways said with its other reading.
 */
export function useReceiptIssueLabel(): (issue: string) => string {
  const t = useIntlayer('receiptIssues');
  const dateNote = useIntlayer('receiptDateNote');
  const { locale } = useLocale();
  return issue => {
    const note = parseDateOrderNote(issue);
    if (note) {
      return fillNote(dateNote.inboxNote.value, { other: formatNoteDate(note.other, locale) });
    }
    return receiptIssueLabel(issue, {
      missingAmount: t.missingAmount.value,
      missingDate: t.missingDate.value,
      potentialDuplicate: t.potentialDuplicate.value,
      pagesNotRead: t.pagesNotRead.value,
      pageUnreadable: t.pageUnreadable.value,
      notRead: t.notRead.value,
      moreThanOneReceipt: t.moreThanOneReceipt.value,
    });
  };
}
