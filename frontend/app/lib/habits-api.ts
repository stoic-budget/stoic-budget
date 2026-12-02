import apiClient from './api';
import type { HabitList, HabitPayeeForgotten, StorageTag } from './contracts';
import { apiQueryDecoded, type ContractInput, checkContract } from './query-fn-schema';

/** The viewer's habits with this month's figures, or `month`'s (`YYYY-MM`). */
export function fetchHabits(month: string | null, signal?: AbortSignal): Promise<HabitList> {
  return apiQueryDecoded({
    url: '/habits',
    params: (month ? { month } : {}) satisfies ContractInput<'HabitsQuery'>,
    signal,
    contract: 'HabitList',
  });
}

export async function createHabit(body: ContractInput<'CreateHabitBody'>): Promise<StorageTag> {
  const response = await apiClient.post('/habits', body);
  return checkContract('StorageTag', response.data, '/habits');
}

export async function updateHabit(
  id: string,
  body: ContractInput<'UpdateHabitBody'>,
): Promise<StorageTag> {
  const response = await apiClient.patch(`/habits/${id}`, body);
  return checkContract('StorageTag', response.data, `/habits/${id}`);
}

export async function deleteHabit(id: string): Promise<void> {
  await apiClient.delete(`/habits/${id}`);
}

/**
 * "Not this payee": the habit stops marking its purchases and comes off the ones
 * it marked. Answers what came off, for an undo.
 */
export async function forgetHabitPayee(id: string, payeeId: string): Promise<HabitPayeeForgotten> {
  const url = `/habits/${id}/payees/${payeeId}`;
  const response = await apiClient.delete(url);
  return checkContract('HabitPayeeForgotten', response.data, url);
}

/** Undo of `forgetHabitPayee`: the payee and what came off get the habit back. */
export async function restoreHabitPayee(
  id: string,
  body: ContractInput<'RestoreHabitPayeeBody'>,
): Promise<void> {
  await apiClient.post(`/habits/${id}/payees`, body);
}
