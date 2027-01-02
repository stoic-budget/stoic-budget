import { ConflictException, ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import type { Repository } from 'typeorm';
import { shownSession } from '../../../common/demo/demo-mode';
import { appError } from '../../../common/errors/app-error';
import {
  AuditAction,
  AuditEvent,
  EntityType,
  Severity,
} from '../../../entities/audit-event.entity';
import { AuthSession } from '../../../entities/auth-session.entity';
import { Notification } from '../../../entities/notification.entity';
import { NotificationPreference } from '../../../entities/notification-preference.entity';
import { PasskeyCredential } from '../../../entities/passkey-credential.entity';
import { User } from '../../../entities/user.entity';
import { WorkspaceMember, WorkspaceRole } from '../../../entities/workspace-member.entity';
import { AuditService } from '../../audit/audit.service';
import { recordSecurityEvent } from '../../auth/security-audit.util';
import { forgetDeletedAccount } from './forget-deleted-account';

/** How many of the user's own audit entries the export carries. */
const EXPORT_AUDIT_LIMIT = 5000;
/** How many of the user's notifications the export carries. */
const EXPORT_NOTIFICATION_LIMIT = 5000;

export interface AccountExport {
  exportedAt: string;
  profile: Record<string, unknown>;
  workspaceMemberships: Array<Record<string, unknown>>;
  authSessions: Array<Record<string, unknown>>;
  passkeys: Array<Record<string, unknown>>;
  notificationPreferences: Record<string, unknown> | null;
  notifications: Array<Record<string, unknown>>;
  auditEvents: Array<Record<string, unknown>>;
}

/**
 * Serves the two things a person can ask about their own account: give me a copy,
 * and delete it. Workspace financial records are deliberately out of scope — those
 * belong to the workspace and its other members, not to one account.
 */
@Injectable()
export class AccountDataService {
  private readonly logger = new Logger(AccountDataService.name);

  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(WorkspaceMember)
    private readonly memberRepository: Repository<WorkspaceMember>,
    @InjectRepository(AuthSession)
    private readonly sessionRepository: Repository<AuthSession>,
    @InjectRepository(NotificationPreference)
    private readonly preferenceRepository: Repository<NotificationPreference>,
    @InjectRepository(Notification)
    private readonly notificationRepository: Repository<Notification>,
    @InjectRepository(AuditEvent)
    private readonly auditRepository: Repository<AuditEvent>,
    @InjectRepository(PasskeyCredential)
    private readonly passkeyRepository: Repository<PasskeyCredential>,
    private readonly auditService: AuditService,
  ) {}

  async exportMyData(userId: string): Promise<AccountExport> {
    const [user, memberships, sessions, preferences, notifications, auditEvents, passkeys] =
      await Promise.all([
        this.userRepository.findOne({ where: { id: userId } }),
        this.memberRepository.find({
          where: { userId },
          relations: { workspace: true },
        }),
        this.sessionRepository.find({ where: { userId }, order: { createdAt: 'DESC' } }),
        this.preferenceRepository.findOne({ where: { userId } }),
        this.notificationRepository.find({
          where: { recipientId: userId },
          order: { createdAt: 'DESC' },
          take: EXPORT_NOTIFICATION_LIMIT,
        }),
        this.auditRepository.find({
          where: { actorId: userId },
          order: { createdAt: 'DESC' },
          take: EXPORT_AUDIT_LIMIT,
        }),
        this.passkeyRepository.find({ where: { userId }, order: { createdAt: 'ASC' } }),
      ]);

    return {
      exportedAt: new Date().toISOString(),
      profile: this.serializeProfile(user),
      workspaceMemberships: memberships.map(member => ({
        workspaceId: member.workspaceId,
        workspaceName: member.workspace?.name ?? null,
        role: member.role,
        permissions: member.permissions,
        lastAccessedAt: member.lastAccessedAt,
        joinedAt: member.createdAt,
      })),
      // Token hashes stay server-side; the export describes the session, not its secret.
      authSessions: sessions.map(session =>
        shownSession({
          id: session.id,
          device: session.device,
          browser: session.browser,
          os: session.os,
          ipAddress: session.ipAddress,
          userAgent: session.userAgent,
          createdAt: session.createdAt,
          lastUsedAt: session.lastUsedAt,
          revokedAt: session.revokedAt,
        }),
      ),
      // The passkey's label and dates; the key and its counter stay server-side.
      passkeys: passkeys.map(passkey => ({
        name: passkey.name,
        deviceType: passkey.deviceType,
        backedUp: passkey.backedUp,
        createdAt: passkey.createdAt,
        lastUsedAt: passkey.lastUsedAt,
      })),
      notificationPreferences: preferences ? { ...preferences, id: undefined } : null,
      notifications: notifications.map(notification => ({ ...notification })),
      auditEvents: auditEvents.map(event => ({ ...event })),
    };
  }

  /**
   * Soft-deletes the caller's own account after a password check, and kills every
   * live session so the JWT that made the request cannot be refreshed afterwards.
   */
  async deleteMyAccount(userId: string, currentPassword: string): Promise<void> {
    const user = await this.userRepository.findOne({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        workspaceId: true,
        passwordHash: true,
      },
    });

    if (!user) {
      throw new ForbiddenException(appError('USER_ACCOUNT_NOT_FOUND'));
    }

    const passwordMatches = await bcrypt.compare(currentPassword, user.passwordHash ?? '');
    if (!passwordMatches) {
      throw new ForbiddenException(appError('AUTH_CURRENT_PASSWORD_INCORRECT'));
    }

    await this.assertNotSoleOwner(userId);

    // Sessions, passkeys and sign-on identities go with it: no way back in.
    // Again under the deletion's lock: a handover to this person may have landed since (#1877).
    const placeholder = await forgetDeletedAccount(this.userRepository.manager, userId, tx =>
      this.assertNotSoleOwner(userId, tx.getRepository(WorkspaceMember)),
    );

    // Only once the deletion has committed, so a refused one is never logged as done
    // (#1877). Signed and labelled with the placeholder the rest of the trail now
    // carries; not the address, which the deletion just took out of the trail.
    await recordSecurityEvent(this.auditService, this.logger, {
      workspaceId: user.workspaceId,
      actorId: user.id,
      actorLabel: placeholder,
      entityType: EntityType.USER,
      entityId: user.id,
      action: AuditAction.DELETE,
      severity: Severity.CRITICAL,
      meta: { reason: 'self-service' },
    });

    this.logger.log(`Account ${userId} deleted on the owner's request`);
  }

  /**
   * Refuses to strand a workspace. Losing its last owner would leave the workspace
   * and everything in it unmanageable, so the user has to hand it over first, or
   * delete it when nobody else is in it.
   */
  private async assertNotSoleOwner(
    userId: string,
    members: Repository<WorkspaceMember> = this.memberRepository,
  ): Promise<void> {
    const ownedWorkspaces = await members.find({
      where: { userId, role: WorkspaceRole.OWNER },
      relations: { workspace: true },
    });

    for (const membership of ownedWorkspaces) {
      const ownerCount = await members.count({
        where: { workspaceId: membership.workspaceId, role: WorkspaceRole.OWNER },
      });

      if (ownerCount <= 1) {
        // Alone in it, there is nobody to transfer ownership to: say so (#1783).
        // A row can outlive its account (a half-done handover), with no one behind it.
        const memberCount = await members
          .createQueryBuilder('member')
          .innerJoin('member.user', 'user', 'user.deletedAt IS NULL')
          .where('member.workspaceId = :workspaceId', { workspaceId: membership.workspaceId })
          .getCount();
        throw new ConflictException(
          appError(memberCount <= 1 ? 'USER_DELETE_ONLY_MEMBER' : 'USER_DELETE_ONLY_OWNER', {
            workspace: membership.workspace?.name ?? membership.workspaceId,
          }),
        );
      }
    }
  }

  private serializeProfile(user: User | null): Record<string, unknown> {
    if (!user) {
      return {};
    }
    const { passwordHash, ...rest } = user;
    return rest;
  }
}
