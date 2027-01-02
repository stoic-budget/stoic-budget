import toast from 'react-hot-toast';
import apiClient from '@/app/lib/api';
import type { ManualExpenseCreated } from '@/app/lib/contracts/statements/statement-writes';
import { enqueue, indexedDbStore, isOfflineStoreAvailable } from '@/app/lib/offline/offline-queue';
import { readOpenWorkspaceId } from '@/app/lib/open-workspace';
import { getQueryClient } from '@/app/lib/query-client';
import type { ManualExpenseDraft } from '@/app/lib/statement-expense-drawer';
import { readTypedMoney } from '@/app/lib/typed-money';
import { extractUploadErrorMessage } from './statement-upload';

// What the endpoint takes (`FilesInterceptor('files', 5)`).
const MAX_ATTACHMENTS = 5;

export interface ManualExpensePayload {
  draft: ManualExpenseDraft;
  date: string;
  files: File[];
  allowDuplicates: boolean;
  /** Money received; money out when absent. */
  direction?: 'in';
}

/** The server takes dot decimals: text it already reads the same way goes as typed. */
function amountForServer({ amount, currency }: ManualExpenseDraft): string {
  const typed = amount.trim();
  const value = readTypedMoney(typed, currency.trim());
  return value === null || Number(typed) === value ? typed : String(value);
}

function manualExpenseFields(
  { draft, date, allowDuplicates, direction }: ManualExpensePayload,
  taxRateId: string,
): Record<string, string> {
  return {
    amount: amountForServer(draft),
    currency: draft.currency.trim(),
    merchant: draft.merchant.trim(),
    description: draft.description.trim(),
    categoryId: draft.categoryId,
    ...(taxRateId ? { taxRateId } : {}),
    ...(draft.walletId ? { walletId: draft.walletId } : {}),
    ...(direction ? { direction } : {}),
    ...(draft.goalId && !direction ? { goalId: draft.goalId } : {}),
    date,
    allowDuplicates: allowDuplicates ? 'true' : 'false',
  };
}

/**
 * Books a hand-entered expense. With no network it waits on the device and goes
 * out when the connection is back, as receipt photos do.
 */
export async function submitManualExpense(
  payload: ManualExpensePayload,
  taxRateId: string,
  onSuccess: () => Promise<void>,
  messages: { created: string; failed: string; savedOffline: string; goalNotLinked: string },
): Promise<void> {
  const fields = manualExpenseFields(payload, taxRateId);

  if (isOfflineStoreAvailable() && typeof navigator !== 'undefined' && !navigator.onLine) {
    // Refused now, while the form is still open: the replay would only drop it.
    if (payload.files.length > MAX_ATTACHMENTS) {
      throw new Error(messages.failed);
    }
    await enqueue(indexedDbStore, {
      kind: 'manual-expense',
      workspaceId: readOpenWorkspaceId(),
      fields,
      files: payload.files,
    });
    toast.success(messages.savedOffline);
    return;
  }

  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    formData.append(key, value);
  }
  for (const file of payload.files) {
    formData.append('files', file);
  }
  let goalLinked: boolean | undefined;
  try {
    const response = await apiClient.post('/statements/manual-expense', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    goalLinked = (response?.data as ManualExpenseCreated | undefined)?.goalLinked;
  } catch (error: unknown) {
    console.error('Failed to create manual expense:', error);
    // The server's reason when it gives one (a photo it could not read, a busy server).
    throw new Error(extractUploadErrorMessage(error, messages.failed), { cause: error });
  }
  toast.success(messages.created);
  if (goalLinked === false) {
    toast.error(messages.goalNotLinked);
  }
  if (fields.goalId) {
    await getQueryClient().invalidateQueries({ queryKey: ['goals'] });
  }
  await onSuccess();
}
