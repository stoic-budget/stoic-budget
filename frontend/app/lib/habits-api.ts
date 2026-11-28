import apiClient from './api';
import type { HabitList, StorageTag } from './contracts';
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

/** "Not this payee": the habit stops marking its purchases and comes off the ones it marked. */
export async function forgetHabitPayee(id: string, payeeId: string): Promise<void> {
  await apiClient.delete(`/habits/${id}/payees/${payeeId}`);
}
