'use client';

import toast from 'react-hot-toast';
import { useIntlayer, useLocale } from '@/app/i18n';
import { plural } from '@/app/lib/plural';

type Text = { value: string };

/** "1 row not confirmed: this statement is waiting for your check…", in the reader's plural form. */
export function heldRows(locale: string, count: number, texts: Record<string, Text>): string {
  return plural(locale, count, {
    one: texts.confirmAllHeldOne.value,
    few: texts.confirmAllHeldFew.value,
    many: texts.confirmAllHeldMany.value,
  });
}

/**
 * The toasts after confirming rows (Review, a transaction's drawer). Rows of a statement held for
 * a check are not confirmed (#1770): they are named, and "Confirmed 0" is not shown beside them.
 */
export function useApprovalToast(
  /** The success line; `{{count}}` becomes the number of rows confirmed. */
  success: string,
): (result: { approved: number; held: number }) => void {
  const { locale } = useLocale();
  const texts = useIntlayer('statementEditPage').labels;
  return ({ approved, held }) => {
    if (approved > 0 || held === 0) toast.success(success.replace('{{count}}', String(approved)));
    if (held > 0) toast.error(heldRows(locale, held, texts));
  };
}
