import {
  type Integration,
  type User,
  type Workspace,
  type WorkspaceInvitation,
  WorkspaceInvitationStatus,
  type WorkspaceMember,
  WorkspaceRole,
} from '@/entities';
import { WorkspacesService } from '@/modules/workspaces/workspaces.service';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { Repository } from 'typeorm';

function createRepoMock<T>() {
  return {
    findOne: vi.fn(),
    find: vi.fn(),
    create: vi.fn((data: Partial<T>) => data as T),
    save: vi.fn(async (data: Partial<T>) => data as T),
    update: vi.fn(async () => ({ affected: 1 })),
    delete: vi.fn(async () => ({ affected: 1 })),
  } as unknown as Repository<T> & Record<string, any>;
}

describe('WorkspacesService', () => {
  const workspaceRepository = createRepoMock<Workspace>();
  const workspaceMemberRepository = createRepoMock<WorkspaceMember>();
  // An ownership handover reads and writes the workspace and both memberships in one
  // transaction; its manager answers from the repository of the entity it is given.
  const repositoryOf = (entity: { name: string }) =>
    entity.name === 'Workspace' ? workspaceRepository : workspaceMemberRepository;
  (workspaceRepository as Record<string, unknown>).manager = {
    transaction: async (work: (tx: unknown) => Promise<unknown>) =>
      work({
        findOne: (entity: { name: string }, options: unknown) => repositoryOf(entity).findOne(options),
        // The handover locks both member rows in one read; each answers as findOne would.
        find: async (_entity: unknown, { where }: { where: { userId: { value: string[] } } }) => {
          const rows = await Promise.all(
            where.userId.value.map(userId =>
              workspaceMemberRepository.findOne({ where: { ...where, userId } }),
            ),
          );
          return rows.filter(Boolean);
        },
        exists: async () => true,
        update: (entity: { name: string }, where: unknown, patch: unknown) =>
          repositoryOf(entity).update(where, patch),
        remove: (row: unknown) => workspaceMemberRepository.remove(row),
      }),
  };
  const invitationRepository = createRepoMock<WorkspaceInvitation>();
  const userRepository = createRepoMock<User>();
  const integrationRepository = createRepoMock<Integration>();
  const auditService = { createEvent: vi.fn() };
  const balanceService = { seedDefaultAccounts: vi.fn(async () => undefined) };
  const categoriesService = { createSystemCategories: vi.fn(async () => undefined) };
  const taxRatesService = { createDefaultTaxRates: vi.fn(async () => undefined) };

  let service: WorkspacesService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new WorkspacesService(
      workspaceRepository as any,
      workspaceMemberRepository as any,
      invitationRepository as any,
      userRepository as any,
      integrationRepository as any,
      auditService as any,
      balanceService as any,
      categoriesService as any,
      taxRatesService as any,
    );
    (service as any).sendInvitationEmail = vi.fn(async () => 'sent');
  });

  describe('ensureUserWorkspace', () => {
    it('returns existing workspace when user.workspaceId is valid', async () => {
      const user = {
        id: 'u1',
        email: 'a@b.com',
        name: 'A',
        workspaceId: 'w1',
      } as User;
      workspaceRepository.findOne = vi.fn(async () => ({ id: 'w1', name: 'W' }) as Workspace);

      const result = await service.ensureUserWorkspace(user);

      expect(result.id).toBe('w1');
      expect(workspaceRepository.create).not.toHaveBeenCalled();
      expect(workspaceMemberRepository.save).not.toHaveBeenCalled();
      expect(userRepository.update).not.toHaveBeenCalled();
      expect(categoriesService.createSystemCategories).not.toHaveBeenCalled();
    });

    it('creates workspace + membership when user has no workspace', async () => {
      const user = {
        id: 'u1',
        email: 'a@b.com',
        name: 'A',
        workspaceId: null,
      } as any as User;
      workspaceRepository.findOne = vi.fn(async () => null);
      workspaceRepository.create = vi.fn(data => ({ ...data }) as any);
      workspaceRepository.save = vi.fn(async (ws: any) => ({
        ...ws,
        id: 'w-new',
        createdAt: new Date(),
      }));

      const result = await service.ensureUserWorkspace(user);

      expect(result.id).toBe('w-new');
      expect(workspaceMemberRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: 'w-new',
          userId: 'u1',
          role: WorkspaceRole.OWNER,
        }),
      );
      expect(userRepository.update).toHaveBeenCalledWith('u1', {
        workspaceId: 'w-new',
      });
      expect(categoriesService.createSystemCategories).toHaveBeenCalledWith('w-new', 'u1');
    });
  });

  describe('inviteMember', () => {
    it('throws ConflictException when inviting an existing member', async () => {
      const currentUser = {
        id: 'u-owner',
        email: 'owner@example.com',
        name: 'Owner',
        workspaceId: 'w1',
      } as User;

      workspaceRepository.findOne = vi.fn(async () => ({
        id: 'w1',
        name: 'W',
        ownerId: 'u-owner',
      }));

      userRepository.findOne = vi.fn(async ({ where }: any) =>
        where?.email === 'member@example.com' ? ({ id: 'u2', workspaceId: null } as any) : null,
      );

      workspaceMemberRepository.findOne = vi.fn(async ({ where }: any) => {
        if (where?.workspaceId === 'w1' && where?.userId === 'u-owner') {
          return {
            id: 'm1',
            role: WorkspaceRole.OWNER,
            permissions: null,
          } as any;
        }
        if (where?.workspaceId === 'w1' && where?.userId === 'u2') {
          return {
            id: 'm2',
            role: WorkspaceRole.MEMBER,
            permissions: null,
          } as any;
        }
        return null;
      });

      await expect(
        service.inviteMember(
          'w1',
          currentUser,
          { email: 'member@example.com', role: WorkspaceRole.MEMBER } as any,
          'https://app.example.com',
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('refuses an owner-role invitation, even from an admin of the workspace', async () => {
      const currentUser = { id: 'u-admin', email: 'admin@example.com', name: 'Admin' } as User;
      workspaceRepository.findOne = vi.fn(async () => ({ id: 'w1', name: 'W', ownerId: 'o' }));
      workspaceMemberRepository.findOne = vi.fn(
        async () => ({ id: 'm1', role: WorkspaceRole.ADMIN, permissions: null }) as any,
      );

      await expect(
        service.inviteMember('w1', currentUser, {
          email: 'second-owner@example.com',
          role: WorkspaceRole.OWNER,
        } as any),
      ).rejects.toThrow(BadRequestException);
      expect(invitationRepository.save).not.toHaveBeenCalled();
    });

    it('refuses an admin-role invitation from an admin: only the owner makes admins (#1931)', async () => {
      const currentUser = { id: 'u-admin', email: 'member-1@example.com', name: 'Member One' } as User;
      workspaceRepository.findOne = vi.fn(async () => ({ id: 'w1', name: 'W', ownerId: 'o' }));
      workspaceMemberRepository.findOne = vi.fn(
        async () => ({ id: 'm1', role: WorkspaceRole.ADMIN, permissions: null }) as any,
      );

      await expect(
        service.inviteMember('w1', currentUser, {
          email: 'member-2@example.com',
          role: WorkspaceRole.ADMIN,
        } as any),
      ).rejects.toThrow(ForbiddenException);
      expect(invitationRepository.save).not.toHaveBeenCalled();
    });

    it('lets the owner invite an admin (#1931)', async () => {
      const currentUser = { id: 'o', email: 'member-1@example.com', name: 'Member One' } as User;
      workspaceRepository.findOne = vi.fn(async () => ({ id: 'w1', name: 'W', ownerId: 'o' }));
      workspaceMemberRepository.findOne = vi.fn(async ({ where }: any) =>
        where.userId === 'o' ? ({ id: 'm1', role: WorkspaceRole.OWNER } as any) : null,
      );
      invitationRepository.findOne = vi.fn(async () => null);
      userRepository.findOne = vi.fn(async () => null);

      const result = await service.inviteMember('w1', currentUser, {
        email: 'member-2@example.com',
        role: WorkspaceRole.ADMIN,
      } as any);

      expect(result.invitation.role).toBe(WorkspaceRole.ADMIN);
    });

    it('refreshes an existing pending invitation and sends email', async () => {
      const currentUser = {
        id: 'u-owner',
        email: 'owner@example.com',
        name: 'Owner',
        workspaceId: 'w1',
      } as User;

      const existingInvitation = {
        id: 'inv-1',
        workspaceId: 'w1',
        email: 'invited@example.com',
        role: WorkspaceRole.MEMBER,
        permissions: null,
        status: WorkspaceInvitationStatus.PENDING,
        token: 'old-token',
        expiresAt: new Date(Date.now() + 1000),
        invitedById: 'someone',
      } as any as WorkspaceInvitation;

      workspaceRepository.findOne = vi.fn(async () => ({
        id: 'w1',
        name: 'W',
        ownerId: 'u-owner',
      }));
      userRepository.findOne = vi.fn(async () => null);
      workspaceMemberRepository.findOne = vi.fn(async ({ where }: any) =>
        where?.workspaceId === 'w1' && where?.userId === 'u-owner'
          ? ({ id: 'm1', role: WorkspaceRole.OWNER, permissions: null } as any)
          : null,
      );
      invitationRepository.findOne = vi.fn(async () => existingInvitation);
      invitationRepository.save = vi.fn(async (inv: any) => inv);

      const result = await service.inviteMember(
        'w1',
        currentUser,
        { email: 'Invited@Example.com', role: WorkspaceRole.MEMBER } as any,
        'https://app.example.com',
      );

      expect(invitationRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'inv-1',
          email: 'invited@example.com',
          status: WorkspaceInvitationStatus.PENDING,
        }),
      );
      expect((service as any).sendInvitationEmail).toHaveBeenCalled();
      expect(result.invitationLink).toMatch(/\/invite\//);
    });
  });

  describe('updateMemberRole', () => {
    it('transfers ownership when owner assigns owner role to another member', async () => {
      const workspace = { id: 'w1', ownerId: 'u-owner' } as Workspace;
      const ownerMembership = {
        id: 'm-owner',
        workspaceId: 'w1',
        userId: 'u-owner',
        role: WorkspaceRole.OWNER,
        permissions: null,
      } as WorkspaceMember;
      const targetMembership = {
        id: 'm-target',
        workspaceId: 'w1',
        userId: 'u-target',
        user: { id: 'u-target' },
        role: WorkspaceRole.VIEWER,
        permissions: null,
      } as WorkspaceMember;

      workspaceRepository.findOne = vi.fn(async () => workspace);
      workspaceMemberRepository.findOne = vi.fn(async ({ where }: any) => {
        if (where?.workspaceId !== 'w1') return null;
        if (where?.userId === 'u-owner') return ownerMembership;
        if (where?.userId === 'u-target') return targetMembership;
        return null;
      });
      workspaceRepository.update = vi.fn(async () => ({ affected: 1 }));
      workspaceMemberRepository.update = vi.fn(async () => ({ affected: 1 }));

      const result = await service.updateMemberRole(
        'w1',
        'u-owner',
        'u-target',
        WorkspaceRole.OWNER,
      );

      expect(workspaceRepository.update).toHaveBeenCalledWith({ id: 'w1' }, { ownerId: 'u-target' });
      expect(workspaceMemberRepository.update).toHaveBeenCalledWith(
        { id: 'm-owner' },
        { role: WorkspaceRole.ADMIN },
      );
      expect(workspaceMemberRepository.update).toHaveBeenCalledWith(
        { id: 'm-target' },
        { role: WorkspaceRole.OWNER, permissions: null },
      );
      expect(result).toEqual(expect.objectContaining({ role: WorkspaceRole.OWNER }));
    });
  });

  describe('cancelInvitation', () => {
    it('marks pending invitation as cancelled', async () => {
      workspaceMemberRepository.findOne = vi.fn(async ({ where }: any) =>
        where?.workspaceId === 'w1' && where?.userId === 'u-admin'
          ? ({ id: 'm-admin', role: WorkspaceRole.ADMIN } as WorkspaceMember)
          : null,
      );

      invitationRepository.findOne = vi.fn(async () => ({
        id: 'inv-1',
        workspaceId: 'w1',
        status: WorkspaceInvitationStatus.PENDING,
      }));
      invitationRepository.save = vi.fn(async (inv: any) => inv);

      const result = await service.cancelInvitation('w1', 'u-admin', 'inv-1');

      expect(invitationRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'inv-1', status: WorkspaceInvitationStatus.CANCELLED }),
      );
      expect(result).toEqual({ message: 'Invitation revoked' });
    });
  });

  describe('getInvitationInfo', () => {
    it('marks pending invitations as expired when TTL has passed', async () => {
      const workspace = { id: 'w1', name: 'W', ownerId: 'u1' } as Workspace;
      const invitation = {
        id: 'inv-1',
        workspaceId: 'w1',
        workspace,
        email: 'invited@example.com',
        role: WorkspaceRole.MEMBER,
        status: WorkspaceInvitationStatus.PENDING,
        token: 't1',
        expiresAt: new Date(Date.now() - 60_000),
      } as any as WorkspaceInvitation;

      invitationRepository.findOne = vi.fn(async () => invitation);
      invitationRepository.save = vi.fn(async (inv: any) => inv);

      const info = await service.getInvitationInfo('t1');

      expect(invitationRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: WorkspaceInvitationStatus.EXPIRED }),
      );
      expect(info.workspace.id).toBe('w1');
      expect(info.status).toBe(WorkspaceInvitationStatus.EXPIRED);
    });

    it('throws BadRequestException for empty token', async () => {
      await expect(service.getInvitationInfo(' ')).rejects.toThrow(BadRequestException);
    });

    it('throws NotFoundException when invitation does not exist', async () => {
      invitationRepository.findOne = vi.fn(async () => null);
      await expect(service.getInvitationInfo('missing')).rejects.toThrow(NotFoundException);
    });
  });

  describe('acceptInvitation', () => {
    it('throws ForbiddenException when logged in as different email', async () => {
      const currentUser = { id: 'u2', email: 'wrong@example.com' } as User;
      invitationRepository.findOne = vi.fn(async () => ({
        id: 'inv-1',
        workspaceId: 'w1',
        email: 'right@example.com',
        role: WorkspaceRole.MEMBER,
        permissions: null,
        status: WorkspaceInvitationStatus.PENDING,
        token: 't1',
        expiresAt: new Date(Date.now() + 60_000),
      }));

      await expect(service.acceptInvitation(currentUser, 't1')).rejects.toThrow(ForbiddenException);
    });

    it('accepts pending invitation and creates membership if missing', async () => {
      const currentUser = { id: 'u2', email: 'invited@example.com' } as User;
      const invitation = {
        id: 'inv-1',
        workspaceId: 'w1',
        email: 'invited@example.com',
        role: WorkspaceRole.MEMBER,
        permissions: { canEditStatements: true },
        invitedById: 'u-owner',
        status: WorkspaceInvitationStatus.PENDING,
        token: 't1',
        expiresAt: new Date(Date.now() + 60_000),
      } as any;

      invitationRepository.findOne = vi.fn(async () => invitation);
      workspaceRepository.findOne = vi.fn(
        async () => ({ id: 'w1', name: 'W', ownerId: 'u-owner' }) as any,
      );
      workspaceMemberRepository.findOne = vi.fn(async () => null);
      workspaceMemberRepository.save = vi.fn(async (m: any) => m);
      invitationRepository.save = vi.fn(async (inv: any) => inv);

      const result = await service.acceptInvitation(currentUser, 't1');

      expect(workspaceMemberRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: 'w1',
          userId: 'u2',
          role: WorkspaceRole.MEMBER,
        }),
      );
      expect(userRepository.update).toHaveBeenCalledWith('u2', {
        workspaceId: 'w1',
      });
      expect(invitationRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: WorkspaceInvitationStatus.ACCEPTED }),
      );
      expect(result.workspaceId).toBe('w1');
    });

    it('does not repoint the home workspace of a user who already has one', async () => {
      // The tenant-isolation bug: accepting an invitation used to overwrite the
      // invitee's home workspace, carrying everything scoped through it into
      // the inviting workspace. Membership alone must grant the access.
      const currentUser = {
        id: 'u2',
        email: 'invited@example.com',
        workspaceId: 'home-workspace',
      } as User;
      const invitation = {
        id: 'inv-1',
        workspaceId: 'w1',
        email: 'invited@example.com',
        role: WorkspaceRole.MEMBER,
        permissions: null,
        invitedById: 'u-owner',
        status: WorkspaceInvitationStatus.PENDING,
        token: 't1',
        expiresAt: new Date(Date.now() + 60_000),
      } as any;

      invitationRepository.findOne = vi.fn(async () => invitation);
      workspaceRepository.findOne = vi.fn(
        async () => ({ id: 'w1', name: 'W', ownerId: 'u-owner' }) as any,
      );
      workspaceMemberRepository.findOne = vi.fn(async () => null);
      workspaceMemberRepository.save = vi.fn(async (m: any) => m);
      invitationRepository.save = vi.fn(async (inv: any) => inv);

      await service.acceptInvitation(currentUser, 't1');

      // Membership is still created — the user does gain access to w1.
      expect(workspaceMemberRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ workspaceId: 'w1', userId: 'u2' }),
      );
      // ...but their home workspace is left alone.
      expect(userRepository.update).not.toHaveBeenCalled();
    });

    const acceptedBefore = (role: WorkspaceRole, status: WorkspaceInvitationStatus) =>
      ({
        id: 'inv-1',
        workspaceId: 'w1',
        email: 'invited@example.com',
        role,
        permissions: null,
        invitedById: 'u-owner',
        status,
        token: 't1',
        expiresAt: new Date(Date.now() + 60_000),
      }) as any;

    it('does not bring a removed member back through the invitation they accepted', async () => {
      const currentUser = { id: 'u2', email: 'invited@example.com' } as User;
      invitationRepository.findOne = vi.fn(async () =>
        acceptedBefore(WorkspaceRole.ADMIN, WorkspaceInvitationStatus.ACCEPTED),
      );
      workspaceRepository.findOne = vi.fn(async () => ({ id: 'w1', name: 'W' }) as any);
      workspaceMemberRepository.findOne = vi.fn(async () => null);
      workspaceMemberRepository.save = vi.fn(async (m: any) => m);

      await expect(service.acceptInvitation(currentUser, 't1')).rejects.toThrow(
        BadRequestException,
      );
      expect(workspaceMemberRepository.save).not.toHaveBeenCalled();
    });

    it('answers an accepted invitation again while the membership lasts', async () => {
      const currentUser = { id: 'u2', email: 'invited@example.com', workspaceId: 'w1' } as User;
      invitationRepository.findOne = vi.fn(async () =>
        acceptedBefore(WorkspaceRole.MEMBER, WorkspaceInvitationStatus.ACCEPTED),
      );
      workspaceRepository.findOne = vi.fn(async () => ({ id: 'w1', name: 'W' }) as any);
      workspaceMemberRepository.findOne = vi.fn(async () => ({ id: 'm1' }) as any);
      workspaceMemberRepository.save = vi.fn(async (m: any) => m);

      await expect(service.acceptInvitation(currentUser, 't1')).resolves.toMatchObject({
        workspaceId: 'w1',
      });
      expect(workspaceMemberRepository.save).not.toHaveBeenCalled();
    });

    it('refuses an admin invitation an admin sent before only the owner could (#1931)', async () => {
      const currentUser = { id: 'u2', email: 'invited@example.com' } as User;
      invitationRepository.findOne = vi.fn(async () => ({
        ...acceptedBefore(WorkspaceRole.ADMIN, WorkspaceInvitationStatus.PENDING),
        invitedById: 'u-admin',
      }));
      workspaceRepository.findOne = vi.fn(async () => ({ id: 'w1', ownerId: 'u-owner' }) as any);
      workspaceMemberRepository.findOne = vi.fn(async () => null);
      workspaceMemberRepository.save = vi.fn(async (m: any) => m);

      await expect(service.acceptInvitation(currentUser, 't1')).rejects.toThrow(
        BadRequestException,
      );
      expect(workspaceMemberRepository.save).not.toHaveBeenCalled();
    });

    it('makes an admin out of the owner’s admin invitation (#1931)', async () => {
      const currentUser = { id: 'u2', email: 'invited@example.com' } as User;
      invitationRepository.findOne = vi.fn(async () =>
        acceptedBefore(WorkspaceRole.ADMIN, WorkspaceInvitationStatus.PENDING),
      );
      workspaceRepository.findOne = vi.fn(async () => ({ id: 'w1', ownerId: 'u-owner' }) as any);
      workspaceMemberRepository.findOne = vi.fn(async () => null);
      workspaceMemberRepository.save = vi.fn(async (m: any) => m);
      invitationRepository.save = vi.fn(async (inv: any) => inv);

      await service.acceptInvitation(currentUser, 't1');

      expect(workspaceMemberRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'u2', role: WorkspaceRole.ADMIN }),
      );
    });

    it('never makes an owner out of an invitation', async () => {
      const currentUser = { id: 'u2', email: 'invited@example.com' } as User;
      invitationRepository.findOne = vi.fn(async () =>
        acceptedBefore(WorkspaceRole.OWNER, WorkspaceInvitationStatus.PENDING),
      );
      workspaceRepository.findOne = vi.fn(async () => ({ id: 'w1', name: 'W' }) as any);
      workspaceMemberRepository.findOne = vi.fn(async () => null);
      workspaceMemberRepository.save = vi.fn(async (m: any) => m);

      await expect(service.acceptInvitation(currentUser, 't1')).rejects.toThrow(
        BadRequestException,
      );
      expect(workspaceMemberRepository.save).not.toHaveBeenCalled();
    });
  });
});
