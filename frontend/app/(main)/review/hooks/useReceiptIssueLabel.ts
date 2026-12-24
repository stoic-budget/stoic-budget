import { formatDate } from '@/app/components/transactions/helpers/transactionFormatters';
import { useIntlayer, useLocale } from '@/app/i18n';
import { fillNote, parseDateOrderNote } from '@/app/lib/receipt-date-note';

/**
 * A receipt issue code in words of the reader's language: the fixed ones, a
 * date that reads both ways with its other reading, anything else as it is.
 */
export function useReceiptIssueLabel(): (issue: string) => string {
  const t = useIntlayer('reviewInbox');
  const dateNote = useIntlayer('receiptDateNote');
  const { locale } = useLocale();
  const fixed: Record<string, string> = {
    missing_amount: t.issueMissingAmount.value,
    missing_date: t.issueMissingDate.value,
    potential_duplicate: t.issuePotentialDuplicate.value,
  };
  return issue => {
    const note = parseDateOrderNote(issue);
    if (note) {
      return fillNote(dateNote.inboxNote.value, { other: formatDate(note.other, locale) });
    }
    return fixed[issue] ?? issue;
  };
}
