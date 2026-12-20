import apiClient from '@/app/lib/api';
import { getQueryClient } from '@/app/lib/query-client';
import type { ContractInput } from '@/app/lib/query-fn-schema';

/**
 * Saves the workspace's name, description and currency. A new currency changes
 * every figure the dashboard holds, so its answers and left to spend are asked
 * again: no tile shows the old currency's figures beside the new one's.
 */
export async function updateWorkspace(
  workspace: { id: string; currency?: string | null },
  body: ContractInput<'UpdateWorkspaceBody'>,
): Promise<void> {
  await apiClient.patch(`/workspaces/${workspace.id}`, body);
  if (body.currency && body.currency !== workspace.currency) {
    const client = getQueryClient();
    await Promise.all([
      client.invalidateQueries({ queryKey: ['dashboard'] }),
      client.invalidateQueries({ queryKey: ['budgets', workspace.id, 'left-to-spend'] }),
    ]);
  }
}
