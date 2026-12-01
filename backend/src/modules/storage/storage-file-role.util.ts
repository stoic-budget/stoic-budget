import { workspaceMemberCanEdit } from '../../common/authz/workspace-permissions';
import { FilePermissionType, type WorkspaceMemberPermissions, WorkspaceRole } from '../../entities';

const RANK: FilePermissionType[] = [
  FilePermissionType.VIEWER,
  FilePermissionType.DOWNLOADER,
  FilePermissionType.EDITOR,
  FilePermissionType.OWNER,
];

interface Grant {
  permissionType: FilePermissionType;
  isActive: boolean;
  canReshare?: boolean | null;
  expiresAt?: Date | string | null;
}

interface Membership {
  role: WorkspaceRole;
  permissions?: WorkspaceMemberPermissions | null;
}

/**
 * The role a file shows its caller and whether they may share or download it,
 * branch for branch as `StorageAccessService.checkFileAccess` decides, so a
 * label, a Share or a Download button never promises what the server refuses:
 * - the uploader, while a member, owns it if their role lets them edit
 *   statements, else views it, and shares it with the right to share files;
 *   a grant does not lift either;
 * - a workspace admin or owner edits and shares it, any other member views it;
 * - every member of the file's workspace, the uploader included, downloads it;
 * - otherwise (and above a plain member) an active grant that has not expired
 *   counts, sharing only as an owner grant or with reshare, downloading as
 *   anything but a viewer grant.
 */
export function fileAccessOf(input: {
  isUploader: boolean;
  membership: Membership | null | undefined;
  grant: Grant | null | undefined;
  now?: Date;
}): { role: FilePermissionType | undefined; canShare: boolean; canDownload: boolean } {
  const { membership } = input;
  if (input.isUploader && membership) {
    const { role, permissions } = membership;
    return {
      role: workspaceMemberCanEdit(role, 'canEditStatements', permissions)
        ? FilePermissionType.OWNER
        : FilePermissionType.VIEWER,
      canShare: workspaceMemberCanEdit(role, 'canShareFiles', permissions),
      canDownload: true,
    };
  }
  if (membership && [WorkspaceRole.ADMIN, WorkspaceRole.OWNER].includes(membership.role)) {
    return { role: FilePermissionType.EDITOR, canShare: true, canDownload: true };
  }

  const { grant } = input;
  const expired = grant?.expiresAt && new Date(grant.expiresAt) < (input.now ?? new Date());
  const usable = grant?.isActive && !expired ? grant : null;
  const roles = [
    ...(membership ? [FilePermissionType.VIEWER] : []),
    ...(usable ? [usable.permissionType] : []),
  ];
  return {
    role: roles.sort((a, b) => RANK.indexOf(b) - RANK.indexOf(a))[0],
    canShare: Boolean(
      usable && (usable.permissionType === FilePermissionType.OWNER || usable.canReshare),
    ),
    canDownload: Boolean(membership) || grantDownloads(usable),
  };
}

/** A grant downloads the file as anything but a viewer grant. */
function grantDownloads(grant: Grant | null): boolean {
  return Boolean(grant && grant.permissionType !== FilePermissionType.VIEWER);
}
