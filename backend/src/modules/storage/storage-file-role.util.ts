import { FilePermissionType, WorkspaceRole } from '../../entities';

const RANK: FilePermissionType[] = [
  FilePermissionType.VIEWER,
  FilePermissionType.DOWNLOADER,
  FilePermissionType.EDITOR,
  FilePermissionType.OWNER,
];

interface Grant {
  permissionType: FilePermissionType;
  isActive: boolean;
  expiresAt?: Date | string | null;
}

/**
 * The role a file shows its caller, by the rules `StorageAccessService.checkFileAccess`
 * applies: the uploader owns it; a workspace admin or owner edits it, any other member
 * views it; an active grant that has not expired counts when it is the stronger one.
 */
export function fileRoleOf(input: {
  isOwner: boolean;
  workspaceRole: WorkspaceRole | null | undefined;
  grant: Grant | null | undefined;
  now?: Date;
}): FilePermissionType | undefined {
  if (input.isOwner) {
    return FilePermissionType.OWNER;
  }
  const roles: FilePermissionType[] = [];
  if (input.workspaceRole) {
    roles.push(
      [WorkspaceRole.ADMIN, WorkspaceRole.OWNER].includes(input.workspaceRole)
        ? FilePermissionType.EDITOR
        : FilePermissionType.VIEWER,
    );
  }
  const { grant } = input;
  const expired = grant?.expiresAt && new Date(grant.expiresAt) < (input.now ?? new Date());
  if (grant?.isActive && !expired) {
    roles.push(grant.permissionType);
  }
  return roles.sort((a, b) => RANK.indexOf(b) - RANK.indexOf(a))[0];
}
