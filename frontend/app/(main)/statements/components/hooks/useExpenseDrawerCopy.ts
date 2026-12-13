import { useIntlayer } from '@/app/i18n';

/**
 * The drawer's words. Opened by "Upload statement", its scan side speaks of the
 * statement; every other way in creates an expense from a receipt.
 */
export function useExpenseDrawerCopy(statementUpload: boolean) {
  const t = useIntlayer('statementsCreateExpenseDrawer');
  const { uploadStatement } = useIntlayer('statementsPage');
  return {
    ...t,
    scanTitle: statementUpload ? uploadStatement : t.createExpense,
    uploadReceipts: statementUpload ? uploadStatement : t.uploadReceipts,
    uploadReceipt: statementUpload ? uploadStatement : t.uploadReceipt,
  };
}
