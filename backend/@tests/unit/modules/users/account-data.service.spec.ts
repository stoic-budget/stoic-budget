import { UserIdentity } from '../../../../src/entities/user-identity.entity';
import { PasskeyCredential } from '../../../../src/entities/passkey-credential.entity';
import { AuthSession } from '../../../../src/entities/auth-session.entity';
import { AuditAction, EntityType, Severity } from '@/entities/audit-event.entity';
import { WorkspaceRole } from '@/entities/workspace-member.entity';
import { AccountDataService } from '@/modules/users/services/account-data.service';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';

const createRepoMock = () => {
  const repo = {
    find: vi.fn().mockResolvedValue([]),
    findOne: vi.fn().mockResolvedValue(null),
    count: vi.fn().mockResolvedValue(0),
    update: vi.fn().mockResolvedValue({ affected: 1 }),
    softDelete: vi.fn().mockResolvedValue({ affected: 1 }),
    delete: vi.fn().mockResolvedValue({ affected: 1 }),
  } as any;
  // The live-member count: members joined to an account that is not deleted.
  const qb = { innerJoin: vi.fn(), where: vi.fn(), getCount: vi.fn().mockResolvedValue(0) };
  qb.innerJoin.mockReturnValue(qb);
  qb.where.mockReturnValue(qb);
  repo.createQueryBuilder = vi.fn(() => qb);
  repo.qb = qb;
  // `forgetDeletedAccount` runs through the manager; its soft delete lands on the repository mock.
  const tx = { delete: vi.fn(), update: vi.fn(), findOne: vi.fn(), getRepository: vi.fn(), query: vi.fn(async () => []), softDelete: (_entity: unknown, id: string) => repo.softDelete(id) };
  repo.manager = { findOne: vi.fn(async () => null), query: vi.fn(async () => []), update: vi.fn(), transaction: (work: (m: typeof tx) => Promise<void>) => work(tx), tx };
  return repo;
};

describe('AccountDataService', () => {
  const userRepo = createRepoMock();
  const memberRepo = createRepoMock();
  const sessionRepo = createRepoMock();
  const preferenceRepo = createRepoMock();
  const notificationRepo = createRepoMock();
  const auditRepo = createRepoMock();
  const passkeyRepo = createRepoMock();
  const auditService = { createEvent: vi.fn() };

  let service: AccountDataService;

  beforeEach(() => {
    vi.clearAllMocks();
    userRepo.find.mockResolvedValue([]);
    memberRepo.find.mockResolvedValue([]);
    sessionRepo.find.mockResolvedValue([]);
    notificationRepo.find.mockResolvedValue([]);
    auditRepo.find.mockResolvedValue([]);
    passkeyRepo.find.mockResolvedValue([]);
    preferenceRepo.findOne.mockResolvedValue(null);
    // The owner check inside the deletion's transaction reads memberships through it.
    userRepo.manager.tx.getRepository.mockReturnValue(memberRepo);
    auditService.createEvent.mockResolvedValue({});
    service = new AccountDataService(
      userRepo,
      memberRepo,
      sessionRepo,
      preferenceRepo,
      notificationRepo,
      auditRepo,
      passkeyRepo,
      auditService as never,
    );
  });

  describe('exportMyData', () => {
    it('never includes the password hash or refresh token hashes', async () => {
      userRepo.findOne.mockResolvedValue({
        id: 'user-1',
        email: 'a@b.c',
        passwordHash: 'super-secret-hash',
      });
      sessionRepo.find.mockResolvedValue([
        {
          id: 'session-1',
          refreshTokenHash: 'refresh-secret',
          device: 'Mac',
          browser: 'Chrome',
          os: 'macOS',
          ipAddress: null,
          userAgent: null,
          createdAt: new Date(),
          lastUsedAt: new Date(),
          revokedAt: null,
        },
      ]);

      const result = await service.exportMyData('user-1');

      const serialized = JSON.stringify(result);
      expect(serialized).not.toContain('super-secret-hash');
      expect(serialized).not.toContain('refresh-secret');
      expect(result.profile.email).toBe('a@b.c');
      expect(result.authSessions).toHaveLength(1);
    });

    it('lists the passkeys by name and dates, never the key or its counter', async () => {
      passkeyRepo.find.mockResolvedValue([
        {
          id: 'passkey-1',
          userId: 'user-1',
          credentialId: 'credential-secret-id',
          publicKey: Buffer.from('public-key-bytes'),
          signCount: 7,
          name: 'Work laptop',
          deviceType: 'multiDevice',
          backedUp: true,
          createdAt: new Date('2026-01-02T00:00:00Z'),
          lastUsedAt: null,
        },
      ]);

      const result = await service.exportMyData('user-1');

      expect(result.passkeys).toEqual([
        {
          name: 'Work laptop',
          deviceType: 'multiDevice',
          backedUp: true,
          createdAt: new Date('2026-01-02T00:00:00Z'),
          lastUsedAt: null,
        },
      ]);
      expect(JSON.stringify(result)).not.toContain('credential-secret-id');
    });
  });

  describe('deleteMyAccount', () => {
    it('rejects a wrong password without touching the account', async () => {
      userRepo.findOne.mockResolvedValue({
        id: 'user-1',
        passwordHash: await bcrypt.hash('right-password', 4),
      });

      await expect(service.deleteMyAccount('user-1', 'wrong-password')).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(userRepo.softDelete).not.toHaveBeenCalled();
      expect(userRepo.manager.tx.update).not.toHaveBeenCalled();
      expect(userRepo.manager.tx.delete).not.toHaveBeenCalled();
      expect(auditService.createEvent).not.toHaveBeenCalled();
    });

    it('refuses to strand a workspace whose only owner is the caller', async () => {
      userRepo.findOne.mockResolvedValue({
        id: 'user-1',
        passwordHash: await bcrypt.hash('right-password', 4),
      });
      memberRepo.find.mockResolvedValue([
        { workspaceId: 'ws-1', role: WorkspaceRole.OWNER, workspace: { name: 'Acme' } },
      ]);
      // One owner (the caller) among three members: hand it over.
      memberRepo.count.mockResolvedValue(1);
      memberRepo.qb.getCount.mockResolvedValue(3);

      await expect(service.deleteMyAccount('user-1', 'right-password')).rejects.toMatchObject({
        response: { code: 'USER_DELETE_ONLY_OWNER', params: { workspace: 'Acme' } },
      });
      expect(userRepo.softDelete).not.toHaveBeenCalled();
    });

    it('refuses when a handover made the caller sole owner after the first check (#1877)', async () => {
      userRepo.findOne.mockResolvedValue({
        id: 'user-1',
        passwordHash: await bcrypt.hash('right-password', 4),
      });
      // Before the deletion's transaction: owns nothing. Inside it, after the
      // memberships went: the owner row a handover just wrote.
      memberRepo.find
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          { workspaceId: 'ws-1', role: WorkspaceRole.OWNER, workspace: { name: 'Acme' } },
        ]);
      memberRepo.count.mockResolvedValue(1);
      memberRepo.qb.getCount.mockResolvedValue(2);

      await expect(service.deleteMyAccount('user-1', 'right-password')).rejects.toMatchObject({
        response: { code: 'USER_DELETE_ONLY_OWNER', params: { workspace: 'Acme' } },
      });
      expect(userRepo.softDelete).not.toHaveBeenCalled();
      // Nothing claims a deletion that did not happen, and the trail keeps its addresses:
      // the redaction runs only after a commit.
      expect(auditService.createEvent).not.toHaveBeenCalled();
      expect(userRepo.manager.query).not.toHaveBeenCalled();
      expect(userRepo.manager.tx.query).not.toHaveBeenCalled();
    });

    it('tells a person alone in their workspace to delete it, not to transfer it (#1783)', async () => {
      userRepo.findOne.mockResolvedValue({
        id: 'user-1',
        passwordHash: await bcrypt.hash('right-password', 4),
      });
      memberRepo.find.mockResolvedValue([
        { workspaceId: 'ws-1', role: WorkspaceRole.OWNER, workspace: { name: 'Acme' } },
      ]);
      memberRepo.count.mockResolvedValue(1);
      memberRepo.qb.getCount.mockResolvedValue(1);

      await expect(service.deleteMyAccount('user-1', 'right-password')).rejects.toBeInstanceOf(
        ConflictException,
      );
      await expect(service.deleteMyAccount('user-1', 'right-password')).rejects.toMatchObject({
        response: { code: 'USER_DELETE_ONLY_MEMBER', params: { workspace: 'Acme' } },
      });
      expect(userRepo.softDelete).not.toHaveBeenCalled();
    });

    it('soft-deletes and revokes every live session when a co-owner remains', async () => {
      userRepo.findOne.mockResolvedValue({
        id: 'user-1',
        passwordHash: await bcrypt.hash('right-password', 4),
      });
      memberRepo.find.mockResolvedValue([
        { workspaceId: 'ws-1', role: WorkspaceRole.OWNER, workspace: { name: 'Acme' } },
      ]);
      memberRepo.count.mockResolvedValue(2);

      await service.deleteMyAccount('user-1', 'right-password');

      // Sessions and passkeys go in the deletion's own transaction.
      expect(userRepo.manager.tx.update).toHaveBeenCalledWith(
        AuthSession,
        expect.objectContaining({ userId: 'user-1' }),
        expect.objectContaining({ revokedAt: expect.any(Date) }),
      );
      expect(userRepo.manager.tx.delete).toHaveBeenCalledWith(PasskeyCredential, { userId: 'user-1' });
      expect(userRepo.manager.tx.delete).toHaveBeenCalledWith(UserIdentity, { userId: 'user-1' });
      expect(userRepo.softDelete).toHaveBeenCalledWith('user-1');
      // The person is forgotten, so the address can register again (#642).
      expect(userRepo.manager.tx.update).toHaveBeenCalledWith(
        expect.anything(),
        'user-1',
        // No "@": the placeholder cannot be registered by anyone first.
        expect.objectContaining({ email: expect.stringMatching(/^deleted:[0-9a-f-]{36}$/), name: 'Deleted user' }),
      );
    });

    it('logs the deletion as CRITICAL into the home workspace once it has committed (#1877)', async () => {
      const passwordHash = await bcrypt.hash('right-password', 4);
      userRepo.findOne.mockResolvedValue({
        id: 'user-1',
        email: 'a@b.c',
        workspaceId: 'ws-home',
        passwordHash,
      });
      memberRepo.find.mockResolvedValue([]);
      auditService.createEvent.mockImplementation(async () => {
        expect(userRepo.softDelete).toHaveBeenCalled();
        return {};
      });

      await service.deleteMyAccount('user-1', 'right-password');

      expect(auditService.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: 'ws-home',
          actorId: 'user-1',
          entityType: EntityType.USER,
          entityId: 'user-1',
          action: AuditAction.DELETE,
          severity: Severity.CRITICAL,
        }),
      );
      const placeholder = (
        userRepo.manager.tx.update.mock.calls.find(([, id]: unknown[]) => id === 'user-1')[2] as { email: string }
      ).email;
      expect(auditService.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({ actorLabel: placeholder, meta: { reason: 'self-service' } }),
      );
      // Commit, then the redaction, then the entry.
      const redacted = Math.max(...userRepo.manager.query.mock.invocationCallOrder);
      expect(redacted).toBeLessThan(auditService.createEvent.mock.invocationCallOrder[0]);
      const payload = JSON.stringify(auditService.createEvent.mock.calls);
      // Written after the trail was redacted: it must not put the address back.
      expect(payload).not.toContain('a@b.c');
      expect(payload).not.toContain(passwordHash);
      expect(payload).not.toContain('right-password');
      expect(userRepo.softDelete).toHaveBeenCalledWith('user-1');
    });

    it('still deletes the account when the audit write fails', async () => {
      userRepo.findOne.mockResolvedValue({
        id: 'user-1',
        workspaceId: 'ws-home',
        passwordHash: await bcrypt.hash('right-password', 4),
      });
      memberRepo.find.mockResolvedValue([]);
      auditService.createEvent.mockRejectedValue(new Error('audit down'));

      await service.deleteMyAccount('user-1', 'right-password');

      expect(userRepo.softDelete).toHaveBeenCalledWith('user-1');
    });
  });
});
