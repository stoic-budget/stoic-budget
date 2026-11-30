import apiClient from '@/app/lib/api';
import type { SmsTransactions } from '@/app/lib/contracts';
import { type ContractInput, checkContract } from '@/app/lib/query-fn-schema';
import { localDay } from '@/app/lib/sms-paste';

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
   * Takes the rows back: their documents are deleted for good, not trashed,
   * so the same messages can be added again.
   */
  async undo(statementIds: string[]): Promise<void> {
    for (const id of statementIds) {
      await apiClient.delete(`/statements/${id}`, { params: { permanent: true } });
    }
  },
};
