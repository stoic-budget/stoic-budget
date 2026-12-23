import { FilePermissionType, WorkspaceRole } from '@/entities';
import { buildStorageService, errorCode, memoryRepo } from './helpers/build-storage-service';

// The role, the share right and the download right a file shows its caller,
// in the list and in the details, must be what the access rules then let them
// do: Share and Download are offered exactly when sharing and downloading go
// through, and an owner or editor label exactly when editing does.

const WS = 'ws-files';
const ME = 'user-me';

type Member = { role: WorkspaceRole; permissions?: Record<string, boolean> | null } | null;
type Grant = Record<string, unknown> | null;

const grant = (permissionType: FilePermissionType, extra: Record<string, unknown> = {}) => ({
  permissionType,
  canReshare: false,
  expiresAt: null,
  ...extra,
});

const callers: Array<[string, boolean, Member, Grant]> = [
  ['the uploader, a member with edit and share rights', true, { role: WorkspaceRole.MEMBER, permissions: { canEditStatements: true, canShareFiles: true } }, null],
  ['the uploader, a member without rights', true, { role: WorkspaceRole.MEMBER }, null],
  ['the uploader, a member without rights, with an editor grant', true, { role: WorkspaceRole.MEMBER }, grant(FilePermissionType.EDITOR, { canReshare: true })],
  ['the uploader as a workspace viewer', true, { role: WorkspaceRole.VIEWER }, null],
  ['the uploader as an admin', true, { role: WorkspaceRole.ADMIN }, null],
  ['the uploader who left, with a viewer grant', true, null, grant(FilePermissionType.VIEWER)],
  ['a member', false, { role: WorkspaceRole.MEMBER }, null],
  ['a workspace viewer', false, { role: WorkspaceRole.VIEWER }, null],
  ['an admin', false, { role: WorkspaceRole.ADMIN }, null],
  ['a workspace owner', false, { role: WorkspaceRole.OWNER }, null],
  ['an admin with a viewer grant', false, { role: WorkspaceRole.ADMIN }, grant(FilePermissionType.VIEWER)],
  ['a member with an editor grant', false, { role: WorkspaceRole.MEMBER }, grant(FilePermissionType.EDITOR)],
  ['a member with a download grant', false, { role: WorkspaceRole.MEMBER }, grant(FilePermissionType.DOWNLOADER)],
  ['a member with a reshareable viewer grant', false, { role: WorkspaceRole.MEMBER }, grant(FilePermissionType.VIEWER, { canReshare: true })],
  ['a member with an owner grant', false, { role: WorkspaceRole.MEMBER }, grant(FilePermissionType.OWNER)],
  ['a member whose reshareable editor grant expired', false, { role: WorkspaceRole.MEMBER }, grant(FilePermissionType.EDITOR, { canReshare: true, expiresAt: new Date('2026-01-01') })],
  ['a member whose editor grant is switched off', false, { role: WorkspaceRole.MEMBER }, grant(FilePermissionType.EDITOR, { isActive: false })],
  ['an accountant', false, { role: WorkspaceRole.ACCOUNTANT, permissions: { canEditStatements: true, canShareFiles: true } }, null],
  ['the uploader as an accountant', true, { role: WorkspaceRole.ACCOUNTANT, permissions: { canEditStatements: true, canShareFiles: true } }, null],
  ['the uploader with the right to share but not to edit', true, { role: WorkspaceRole.MEMBER, permissions: { canShareFiles: true } }, null],
  ['a member with a reshareable editor grant that runs another month', false, { role: WorkspaceRole.MEMBER }, grant(FilePermissionType.EDITOR, { canReshare: true, expiresAt: new Date(Date.now() + 30 * 86_400_000) })],
  ['a stranger with an editor grant', false, null, grant(FilePermissionType.EDITOR)],
  ['a stranger with a reshareable viewer grant', false, null, grant(FilePermissionType.VIEWER, { canReshare: true })],
  ['a stranger with a viewer grant', false, null, grant(FilePermissionType.VIEWER)],
  ['a stranger with a download grant', false, null, grant(FilePermissionType.DOWNLOADER)],
  ['a stranger with an owner grant', false, null, grant(FilePermissionType.OWNER)],
  ['a member with a viewer grant', false, { role: WorkspaceRole.MEMBER }, grant(FilePermissionType.VIEWER)],
];

function world(isUploader: boolean, member: Member, fileGrant: Grant) {
  const file = { id: 'st-1', workspaceId: WS, userId: isUploader ? ME : 'user-peer', fileName: 'st-1.pdf', tags: [], deletedAt: null };
  const built = buildStorageService({
    statementRepository: memoryRepo([file]),
    workspaceMemberRepository: memoryRepo(
      member ? [{ id: 'm-me', workspaceId: WS, userId: ME, permissions: null, ...member }] : [],
    ),
    filePermissionRepository: memoryRepo(
      fileGrant ? [{ id: 'perm-1', statementId: 'st-1', userId: ME, isActive: true, statement: file, ...fileGrant }] : [],
    ),
  });
  const qb: any = {};
  for (const method of ['select', 'andWhere', 'leftJoinAndSelect', 'where', 'orderBy', 'distinct']) {
    qb[method] = vi.fn(() => qb);
  }
  qb.getRawMany = vi.fn(async () => [{ id: file.id }]);
  qb.getMany = vi.fn(async () => (member ? [file] : []));
  built.deps.statementRepository.createQueryBuilder.mockReturnValue(qb);
  built.deps.statementRepository.query = vi.fn(async () => [{ hidden: false }]);
  return built;
}

const allowed = async (promise: Promise<unknown>) => (await errorCode(promise)) === 'resolved';

describe('Storage shows each caller the rights the access rules give', () => {
  it.each(callers)('%s', async (_name, isUploader, member, fileGrant) => {
    const canShare = await allowed(world(isUploader, member, fileGrant).service.createSharedLink('st-1', ME, { permission: 'view' }));
    const canEdit = await allowed(world(isUploader, member, fileGrant).service.moveFileToTrash('st-1', ME));
    const canDownload = await allowed(world(isUploader, member, fileGrant).service.downloadFile('st-1', ME));

    const details = await world(isUploader, member, fileGrant).service.getFileDetails('st-1', ME);
    expect(details.canShare).toBe(canShare);
    expect(details.canDownload).toBe(canDownload);
    expect([FilePermissionType.OWNER, FilePermissionType.EDITOR].includes(details.userPermission as FilePermissionType)).toBe(canEdit);

    // The list is asked for in a workspace the caller belongs to.
    if (member) {
      const [row] = await world(isUploader, member, fileGrant).service.getStorageFiles(ME, WS);
      expect([row.permissionType, Boolean(row.canReshare)]).toEqual([details.userPermission, details.canShare]);
    }
  });
});
