import { checkContract } from '@/app/lib/query-fn-schema';
import { api } from '../lib/api';

export async function apiOpenVersion(versionId: string): Promise<string> {
  // Restoring the copy happens in this request, so it may take a few seconds.
  const response = await api.post(`/versions/${versionId}/open`);
  const { workspaceId } = await checkContract(
    'OpenedWorkspaceVersion',
    response.data,
    '/versions/:id/open',
  );
  return workspaceId;
}
