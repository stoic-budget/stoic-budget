import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { createHmac, randomBytes } from 'crypto';
import { IsNull, LessThan, type Repository } from 'typeorm';
import { APP_NAME } from '../../common/brand';
import { appError } from '../../common/errors/app-error';
import { hashPassword } from '../../common/utils/password-hash.util';
import { requireSecret } from '../../common/utils/required-secret.util';
import type { Passkey, ResetLinkRequested } from '../../contracts';
import { AuditAction, EntityType, Severity } from '../../entities/audit-event.entity';
import { AuthSession } from '../../entities/auth-session.entity';
import { PasskeyCredential } from '../../entities/passkey-credential.entity';
import { PasswordResetToken } from '../../entities/password-reset-token.entity';
import { User } from '../../entities/user.entity';
import { UserIdentity } from '../../entities/user-identity.entity';
import { AuditService } from '../audit/audit.service';
import { CalendarFeedRevocationService } from '../calendar-feed/calendar-feed-revocation.service';
import { MailerService } from '../mailer/mailer.service';
import { McpOAuthGrantsService } from '../mcp-oauth/mcp-oauth-grants.service';
import { recordOidcEvent } from './oidc/oidc-audit';
import { deleteOwnPasskeys, toPasskey } from './passkeys/passkey-helpers';
import { PasskeysService } from './passkeys/passkeys.service';
import { recordSecurityEvent } from './security-audit.util';

const TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour

@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger(PasswordResetService.name);

  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(PasswordResetToken)
    private readonly tokenRepository: Repository<PasswordResetToken>,
    @InjectRepository(PasskeyCredential)
    private readonly passkeyRepository: Repository<PasskeyCredential>,
    private readonly mailerService: MailerService,
    private readonly configService: ConfigService,
    private readonly auditService: AuditService,
    private readonly passkeysService: PasskeysService,
    private readonly mcpOAuthGrants: McpOAuthGrantsService,
    private readonly calendarFeeds: CalendarFeedRevocationService,
  ) {}

  /**
   * Always resolves the same way whether or not the address belongs to an
   * account. Reporting "no such user" here would turn this endpoint into an
   * account-enumeration oracle, which is the usual way a reset flow leaks.
   * The answer says only whether the server itself has mail set up (#1782),
   * decided before the account is looked up: never what became of this mail.
   */
  async requestReset(email: string): Promise<ResetLinkRequested> {
    const answer = this.mailerService.isServerMailConfigured()
      ? {
          serverSendsMail: true,
          message: 'If that address has an account, a reset link is on its way.',
        }
      : {
          serverSendsMail: false,
          message:
            'This server has no e-mail of its own set up. A reset link can only reach you if that address has an account and your own SMTP server is set up to send your account mail. Otherwise, ask whoever runs this server to set up e-mail.',
        };
    await this.sendResetLink(email);
    return answer;
  }

  private async sendResetLink(email: string): Promise<void> {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await this.userRepository.findOne({
      where: { email: normalizedEmail },
      // workspaceId included so the mailer can use the SMTP the user set up in
      // their home workspace (see getAccountSmtpSettings).
      select: {
        id: true,
        email: true,
        name: true,
        isActive: true,
        workspaceId: true,
      },
    });

    if (!user || user.isActive === false) {
      this.logger.log('Password reset requested for an unknown or inactive address');
      return;
    }

    // Supersede any outstanding request: a user who clicks "forgot password"
    // twice should not leave an extra live token behind.
    await this.tokenRepository.delete({ userId: user.id, usedAt: IsNull() });

    const token = randomBytes(32).toString('hex');
    await this.tokenRepository.save(
      this.tokenRepository.create({
        userId: user.id,
        tokenHash: this.hashToken(token),
        expiresAt: new Date(Date.now() + TOKEN_TTL_MS),
        usedAt: null,
      }),
    );

    const resetUrl = `${this.frontendBaseUrl()}/reset-password?token=${encodeURIComponent(token)}`;

    // Delivery must never change the response. A mail failure that surfaced as
    // an error here would answer differently for a real address than for an
    // unknown one, which is precisely the enumeration leak this endpoint's
    // neutral message exists to prevent.
    try {
      const sent = await this.mailerService.send({
        to: user.email,
        subject: `Reset your ${APP_NAME} password`,
        text: [
          `Hello${user.name ? ` ${user.name}` : ''},`,
          '',
          `We received a request to reset your ${APP_NAME} password.`,
          `Open this link to choose a new one (valid for 1 hour): ${resetUrl}`,
          '',
          'If you did not ask for this, you can ignore this email — your password stays unchanged.',
        ].join('\n'),
        accountOf: user,
      });

      if (!sent) {
        // The mailer returns false rather than throwing when SMTP is unconfigured.
        this.logger.warn('Password reset email could not be sent — SMTP is not configured');
      }
    } catch (error) {
      this.logger.error(
        `Password reset email failed to send: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /**
   * The passkeys of the account a reset link belongs to, so the person can see
   * and drop any they did not add. Reading does not spend the link, and a bad
   * link gets exactly the answer the reset itself gives.
   */
  async listPasskeys(token: string): Promise<Passkey[]> {
    const { user } = await this.redeemable(token);
    const rows = await this.passkeyRepository.find({
      where: { userId: user.id },
      order: { createdAt: 'ASC' },
    });
    return rows.map(toPasskey);
  }

  async resetPassword(
    token: string,
    newPassword: string,
    removePasskeyIds: readonly string[] = [],
  ): Promise<void> {
    const { record, user } = await this.redeemable(token);
    const passwordHash = await hashPassword(newPassword);
    const hadPassword = user.passwordSet !== false;

    // One transaction: the link is spent, the password changed, every session
    // revoked, the chosen passkeys removed and single sign-on unlinked, or none
    // of it happens.
    const { removed, unlinked } = await this.userRepository.manager.transaction(async manager => {
      // Claimed with a conditional update, so two submits of one link cannot both pass.
      const claimed = await manager.update(
        PasswordResetToken,
        { id: record.id, usedAt: IsNull() },
        { usedAt: new Date() },
      );
      if (!claimed.affected) {
        throw new BadRequestException(appError('AUTH_RESET_LINK_INVALID'));
      }
      // Bump the token version and revoke sessions: whoever forced the reset —
      // the owner recovering, or someone kicking out an intruder — expects every
      // existing login to stop working.
      await manager.update(User, { id: user.id }, { passwordHash, passwordSet: true });
      await manager.increment(User, { id: user.id }, 'tokenVersion', 1);
      // IsNull(), not `revokedAt: null` — TypeORM renders a literal null
      // comparison for the latter, which never matches, so nothing was revoked.
      await manager.update(
        AuthSession,
        { userId: user.id, revokedAt: IsNull() },
        { revokedAt: new Date() },
      );
      // A provider account linked to an account with a password may be the
      // intruder's, so the reset that shuts them out unlinks it too. An account
      // made by single sign-on keeps its own: without a password it could link
      // nothing more, so what it has is its owner's.
      const identities = hadPassword
        ? await manager.find(UserIdentity, { where: { userId: user.id } })
        : [];
      if (identities.length > 0) await manager.delete(UserIdentity, { userId: user.id });
      return {
        removed: await deleteOwnPasskeys(manager, user.id, removePasskeyIds),
        unlinked: identities,
      };
    });

    await recordSecurityEvent(this.auditService, this.logger, {
      workspaceId: user.workspaceId,
      actorId: user.id,
      entityType: EntityType.USER,
      entityId: user.id,
      action: AuditAction.UPDATE,
      severity: Severity.WARN,
      meta: {
        password: 'reset',
        sessions: 'all-revoked',
        ...(unlinked.length > 0 ? { singleSignOn: 'all-unlinked' } : {}),
      },
    });
    for (const identity of unlinked) {
      await recordOidcEvent(this.auditService, this.logger, 'unlinked', {
        user,
        issuer: identity.issuer,
        identityId: identity.id,
      });
    }
    if (removed.length > 0) {
      await this.passkeysService.reportRemoved(user, removed, 'password-reset');
    }
    // The same goes for apps connected over OAuth: their tokens are not tied to
    // the token version, so each grant is revoked, in every workspace, and logged.
    await this.mcpOAuthGrants.revokeAllOfUser(user.id, 'password_reset');
    // Calendar feed links end too, in every workspace. Last, so a failure here
    // cannot cost the removed passkeys their audit rows and their notice.
    await this.calendarFeeds.revokeAllOf(user.id);
  }

  /**
   * The live grant behind a reset link and its active user. One message for
   * every failure mode: expired, already used, never existed. Distinguishing
   * them tells an attacker which guesses were closer.
   */
  private async redeemable(token: string): Promise<{ record: PasswordResetToken; user: User }> {
    const record = await this.tokenRepository.findOne({
      where: { tokenHash: this.hashToken(token) },
    });
    if (!record || record.usedAt || record.expiresAt.getTime() < Date.now()) {
      throw new BadRequestException(appError('AUTH_RESET_LINK_INVALID'));
    }

    const user = await this.userRepository.findOne({ where: { id: record.userId } });
    if (!(user && user.isActive !== false)) {
      throw new BadRequestException(appError('AUTH_RESET_LINK_INVALID'));
    }
    return { record, user };
  }

  /** Housekeeping so spent and stale grants do not accumulate forever. */
  @Cron(CronExpression.EVERY_DAY_AT_4AM)
  async purgeExpiredTokens(): Promise<void> {
    await this.tokenRepository.delete({ expiresAt: LessThan(new Date()) });
  }

  /**
   * Stored as an HMAC, not the raw value: a leaked database row must not be
   * usable as a reset link.
   */
  private hashToken(token: string): string {
    const secret = requireSecret(
      'PASSWORD_RESET_TOKEN_SECRET or JWT_SECRET',
      this.configService.get<string>('PASSWORD_RESET_TOKEN_SECRET'),
      this.configService.get<string>('JWT_SECRET'),
    );
    return createHmac('sha256', secret).update(token).digest('hex');
  }

  private frontendBaseUrl(): string {
    return (
      this.configService.get<string>('FRONTEND_URL') ||
      this.configService.get<string>('APP_URL') ||
      'http://localhost:3000'
    );
  }
}
