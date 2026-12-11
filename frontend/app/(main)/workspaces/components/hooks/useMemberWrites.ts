import apiClient from '@/app/lib/api';
import { getQueryClient } from '@/app/lib/query-client';
import type { ContractInput } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';

type Role = ContractInput<'UpdateMemberRoleBody'>['role'];
type Permissions = ContractInput<'UpdateMemberPermissionsBody'>['permissions'];

/**
 * The writes that change who is in the workspace and what they may do. Review,
 * @mentions and goal followers keep the member list for 5 minutes, so each one
 * marks it stale.
 */
export function useMemberWrites(workspaceId: string | undefined) {
  const url = (memberId: string) => `/workspaces/${workspaceId}/members/${memberId}`;
  const changed = () => {
    void getQueryClient().invalidateQueries({
      queryKey: queryKeys.workspaceMembers(workspaceId ?? null),
    });
  };
  return {
    removeMember: async (memberId: string): Promise<void> => {
      await apiClient.delete(url(memberId));
      changed();
    },
    changeRole: async (memberId: string, role: Role): Promise<void> => {
      await apiClient.patch(`${url(memberId)}/role`, {
        role,
      } satisfies ContractInput<'UpdateMemberRoleBody'>);
      changed();
    },
    setPermissions: async (memberId: string, permissions: Permissions): Promise<void> => {
      await apiClient.patch(`${url(memberId)}/permissions`, {
        permissions,
      } satisfies ContractInput<'UpdateMemberPermissionsBody'>);
      changed();
    },
  };
}
