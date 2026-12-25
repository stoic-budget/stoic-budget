import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { type EntityManager, IsNull, Not, Raw } from 'typeorm';
import { AuthSession } from '../../../entities/auth-session.entity';
import { EmailChangeToken } from '../../../entities/email-change-token.entity';
import { PasskeyCredential } from '../../../entities/passkey-credential.entity';
import { User } from '../../../entities/user.entity';
import { UserIdentity } from '../../../entities/user-identity.entity';
import {
  WorkspaceInvitation,
  WorkspaceInvitationStatus,
} from '../../../entities/workspace-invitation.entity';
import { WorkspaceMember, WorkspaceRole } from '../../../entities/workspace-member.entity';
import { redactAuditAddress } from './redact-audit-address';

const logger = new Logger('ForgetDeletedAccount');

/**
 * A deleted account keeps its row (workspaces, audit trail and authorship
 * still point at it) but not the person (#642): the address, name and
 * contact details are replaced, so the same e-mail or single sign-on login
 * can register again instead of hitting the unique index with a 500.
 * Sessions and passkeys go in the same transaction, so a failure leaves the
 * account as it was. The placeholder address has no "@" and a random part:
 * no one can register it first and so block someone's deletion. Pending
 * invitations to the address and pending e-mail changes go too: they hold
 * an address the person asked to be forgotten. Accepted invitations stay as
 * the workspace's history but lose the address (it becomes a placeholder like
 * the user's); they hold no accepted-by id, so they are matched by address.
 * The address also leaves `audit_events` (#1213): the rows stay, the address
 * becomes the account's own placeholder. That runs once the deletion has
 * committed, in batches of short statements outside its transaction: a refused
 * deletion never reaches it (#1877), and a long trail holds no lock that a
 * workspace deletion or another account deletion could deadlock on. The deletion
 * keeps the old address in `pending_redaction_address` until the redaction is
 * through: after an error, a crash or a restart `AddressRedactionSweep` finishes it.
 * The person leaves every workspace they were in, as a removed member does
 * (#1779): no blank row stays in Members, counted, or offered as the next owner
 * (#1855). Their calendar feeds, assistant grants and personal tags go with it.
 * An owner row stays: an instance admin can delete an owner, and taking the row
 * would leave that workspace with no owner row at all.
 */
export async function forgetDeletedAccount(
  manager: EntityManager,
  userId: string,
  /**
   * Runs right after the memberships go, in the same transaction: a refusal there
   * keeps the account whole. A handover to this person waits for or beats the
   * deletion on the member row, so its outcome is settled here (#1877).
   */
  checkMemberships?: (tx: EntityManager) => Promise<void>,
): Promise<string> {
  const placeholder = `deleted:${randomUUID()}`;
  const current = await manager.findOne(User, {
    where: { id: userId },
    select: { id: true, email: true },
    withDeleted: true,
  });
  await manager.transaction(async tx => {
    await tx.update(AuthSession, { userId, revokedAt: IsNull() }, { revokedAt: new Date() });
    await tx.delete(PasskeyCredential, { userId });
    await tx.delete(UserIdentity, { userId });
    await tx.delete(EmailChangeToken, { userId });
    await tx.delete(WorkspaceMember, { userId, role: Not(WorkspaceRole.OWNER) });
    await checkMemberships?.(tx);
    // Read above, before the address is replaced; invitations compare it trimmed and lower-case.
    if (current?.email) {
      const sentTo = Raw(alias => `LOWER(TRIM(${alias})) = :email`, {
        email: current.email.trim().toLowerCase(),
      });
      await tx.delete(WorkspaceInvitation, {
        email: sentTo,
        status: WorkspaceInvitationStatus.PENDING,
      });
      await tx.update(
        WorkspaceInvitation,
        { email: sentTo, status: WorkspaceInvitationStatus.ACCEPTED },
        { email: `deleted:${randomUUID()}` },
      );
    }
    await tx.update(User, userId, {
      email: placeholder,
      pendingRedactionAddress: current?.email ?? null,
      name: 'Deleted user',
      // No hash compares equal to it: the account cannot be signed into.
      passwordHash: '',
      company: null,
      avatarUrl: null,
      telegramId: null,
      telegramChatId: null,
      telegramWorkspaceId: null,
      twoFactorSecret: null,
      twoFactorRecoveryCodes: [],
    });
    await tx.softDelete(User, userId);
  });
  await finishAddressRedaction(manager, {
    userId,
    address: current?.email ?? null,
    placeholder,
  });
  return placeholder;
}

/**
 * Takes a deleted account's address out of the audit trail, then forgets it. Never
 * throws: the account is gone either way, and the address stays noted for a rerun.
 */
export async function finishAddressRedaction(
  manager: EntityManager,
  who: { userId: string; address: string | null; placeholder: string },
): Promise<void> {
  try {
    await redactAuditAddress(manager, who);
    await manager.update(User, who.userId, { pendingRedactionAddress: null });
  } catch (error) {
    logger.error(
      `Account ${who.userId} deleted, but its address is still in the audit trail, will retry: ${String(error)}`,
    );
  }
}
