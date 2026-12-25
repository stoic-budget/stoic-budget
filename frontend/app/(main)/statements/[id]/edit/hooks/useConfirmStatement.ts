'use client';

import { useState } from 'react';
import { toast } from 'react-hot-toast';
import { useIntlayer, useLocale } from '@/app/i18n';
import apiClient from '@/app/lib/api';
import { invalidateFinancialData } from '@/app/lib/invalidate-document-lists';
import { plural } from '@/app/lib/plural';
import { checkContract } from '@/app/lib/query-fn-schema';

type ConfirmLabels = { done: string; failed: string };

type Text = { value: string };

/** "1 row still needs a category", in the reader's plural form. */
export function uncategorizedRows(
  locale: string,
  count: number,
  texts: Record<string, Text>,
): string {
  return plural(locale, count, {
    one: texts.confirmAllUncategorizedOne.value,
    few: texts.confirmAllUncategorizedFew.value,
    many: texts.confirmAllUncategorizedMany.value,
  });
}

/** "1 row not confirmed: this statement is waiting for your check…", in the reader's plural form. */
function heldRows(locale: string, count: number, texts: Record<string, Text>): string {
  return plural(locale, count, {
    one: texts.confirmAllHeldOne.value,
    few: texts.confirmAllHeldFew.value,
    many: texts.confirmAllHeldMany.value,
  });
}

/**
 * Confirms every categorised row of the statement in one go (Review would ask
 * row by row). Rows without a category stay unconfirmed and are reported, and
 * so is every row of a statement held for a check (balance off or possibly
 * misread): it stays out of the figures until its discrepancy is confirmed on its page.
 */
export function useConfirmStatement(
  statementId: string,
  reload: () => Promise<void>,
  labels: ConfirmLabels,
): { confirming: boolean; confirmAll: () => Promise<void> } {
  const [confirming, setConfirming] = useState(false);
  const { locale } = useLocale();
  const texts = useIntlayer('statementEditPage').labels;

  const confirmAll = async (): Promise<void> => {
    setConfirming(true);
    try {
      const response = await apiClient.post(`/review-inbox/statements/${statementId}/approve`);
      const { approved, uncategorized, held } = await checkContract(
        'StatementApproved',
        response.data,
        '/review-inbox/statements/:id/approve',
      );
      // "Confirmed 0 rows" beside "N rows still need a category" reads as success: say only the true one.
      if (approved > 0 || (uncategorized === 0 && held === 0)) {
        toast.success(labels.done.replace('{count}', String(approved)));
      }
      if (uncategorized > 0) {
        toast.error(uncategorizedRows(locale, uncategorized, texts));
      }
      if (held > 0) {
        toast.error(heldRows(locale, held, texts));
      }
      // Confirmed rows start counting in every figure.
      invalidateFinancialData();
      await reload();
    } catch (error) {
      console.error('Failed to confirm statement rows', error);
      toast.error(labels.failed);
    } finally {
      setConfirming(false);
    }
  };

  return { confirming, confirmAll };
}
