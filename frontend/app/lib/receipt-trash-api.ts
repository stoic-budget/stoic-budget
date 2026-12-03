import apiClient from '@/app/lib/api';
import { type ContractInput, checkContract } from '@/app/lib/query-fn-schema';

/** One page of the receipts in the trash, most recently deleted first. */
export async function fetchReceiptTrash(limit: number, offset: number) {
  const url = '/receipts/trash';
  const params = { limit, offset } satisfies ContractInput<'ReceiptTrashQuery'>;
  const response = await apiClient.get(url, { params });
  return checkContract('ReceiptTrashPage', response.data, url);
}

/** Brings a receipt back; the answer says what became of its expense and its scan. */
export async function restoreReceipt(id: string) {
  const url = `/receipts/${id}/restore`;
  const response = await apiClient.post(url);
  return checkContract('ReceiptRestoreResult', response.data, url);
}

/** Deletes a trashed receipt for good, with its files. */
export async function purgeReceipt(id: string): Promise<void> {
  await apiClient.delete(`/receipts/trash/${id}`);
}

/** Deletes every trashed receipt for good; answers how many went. */
export async function emptyReceiptTrash(): Promise<number> {
  const url = '/receipts/trash';
  const response = await apiClient.delete(url);
  return (await checkContract('ReceiptTrashEmptied', response.data, url)).purged;
}
