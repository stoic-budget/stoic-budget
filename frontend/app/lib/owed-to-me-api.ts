import apiClient from '@/app/lib/api';
import type { OwedForTransaction, OwedToMeList, SetOwedBody } from '@/app/lib/contracts';
import { checkContract } from '@/app/lib/query-fn-schema';

const forRow = (id: string) => `/owed-to-me/transactions/${id}`;

export async function fetchOwedList(signal?: AbortSignal): Promise<OwedToMeList> {
  const { data } = await apiClient.get('/owed-to-me', { signal });
  return checkContract('OwedToMeList', data, '/owed-to-me');
}

export async function fetchOwedForRow(
  id: string,
  signal?: AbortSignal,
): Promise<OwedForTransaction> {
  const { data } = await apiClient.get(forRow(id), { signal });
  return checkContract('OwedForTransaction', data, '/owed-to-me/transactions/:id');
}

export async function setOwed(id: string, body: SetOwedBody): Promise<void> {
  await apiClient.put(forRow(id), body);
}

export async function clearOwed(id: string): Promise<void> {
  await apiClient.delete(forRow(id));
}

export async function writeOffOwed(id: string): Promise<void> {
  await apiClient.post(`${forRow(id)}/write-off`);
}
