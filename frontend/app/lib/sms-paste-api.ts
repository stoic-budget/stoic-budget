import apiClient from '@/app/lib/api';
import { getApiErrorStatus } from '@/app/lib/api-error';
import type { SmsTransactions } from '@/app/lib/contracts';
import { type ContractInput, checkContract } from '@/app/lib/query-fn-schema';
import { localDay } from '@/app/lib/sms-paste';

/** A key for one paste. Not crypto.randomUUID: it is missing on plain-http self-hosted instances. */
export function pasteKey(): string {
  return `sms-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export const smsPasteApi = {
  /** `idempotencyKey`: a retry of the same paste returns the first answer, not new rows. */
  async create(text: string, idempotencyKey: string): Promise<SmsTransactions> {
    const response = await apiClient.post(
      '/statements/sms',
      { text, receivedOn: localDay() } satisfies ContractInput<'CreateFromSmsBody'>,
      { headers: { 'idempotency-key': idempotencyKey } },
    );
    return checkContract('SmsTransactions', response.data, '/statements/sms');
  },

  /**
   * Takes one row back: its document is deleted for good, not trashed, so the
   * same message can be added again. A document already gone counts as taken back.
   */
  async undo(statementId: string): Promise<void> {
    try {
      await apiClient.delete(`/statements/${statementId}`, { params: { permanent: true } });
    } catch (error) {
      if (getApiErrorStatus(error) !== 404) {
        throw error;
      }
    }
  },
};
