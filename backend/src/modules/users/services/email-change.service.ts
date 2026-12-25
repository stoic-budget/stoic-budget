import { BadRequestException, ConflictException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, type Repository } from 'typeorm';
import { APP_NAME } from '../../../common/brand';
import { appError } from '../../../common/errors/app-error';
import { requireSecret } from '../../../common/utils/required-secret.util';
import {
  createVerificationToken,
  hashVerificationToken,
} from '../../../common/utils/verification-token.util';
import type { EmailChangeRequested } from '../../../contracts';
import { AuditAction, EntityType, Severity } from '../../../entities/audit-event.entity';
import { EmailChangeToken } from '../../../entities/email-change-token.entity';
import { User } from '../../../entities/user.entity';
import { AuditService } from '../../audit/audit.service';
import { recordSecurityEvent } from '../../auth/security-audit.util';
import { MailerService } from '../../mailer/mailer.service';

const TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

/** The English answer for API clients; the app writes its own, by `mail`, in the person's language. */
const MAIL_MESSAGES: Record<EmailChangeRequested['mail'], (email: string) => string> = {
  sent: email => `Confirm the change from the link we sent to ${email}.`,
  'no-mail-server': email =>
    `This server cannot send e-mail, so no confirmation link went to ${email}. Your address stays as it is. Ask whoever runs this server to set up e-mail.`,
  failed: email =>
    `The confirmation link to ${email} could not be sent. Your address stays as it is. Try again in a few minutes.`,
};

@Injectable()
export class EmailChangeService {
  private readonly logger = new Logger(EmailChangeService.name);

  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(EmailChangeToken)
    private readonly tokenRepository: Repository<EmailChangeToken>,
    private readonly mailerService: MailerService,
    private readonly configService: ConfigService,
    private readonly auditService: AuditService,
  ) {}

  /**
   * Records the requested address and mails a confirmation link to it. The
   * account is not touched until that link is opened: accepting an unverified
   * address let anyone point their account at a mailbox they cannot read, which
   * silently breaks every recovery path that depends on it — password reset
   * most of all. The answer says what became of the link (#1782): a server
   * without mail must not claim to have sent one.
   */
  async requestEmailChange(user: User, newEmail: string): Promise<EmailChangeRequested> {
    const normalized = newEmail.trim().toLowerCase();

    if (normalized === user.email.toLowerCase()) {
      throw new BadRequestException(appError('USER_EMAIL_UNCHANGED'));
    }

    const taken = await this.userRepository.findOne({
      where: { email: normalized, id: Not(user.id) },
      select: {
        id: true,
      },
    });
    if (taken) {
      throw new ConflictException(appError('USER_EMAIL_IN_USE'));
    }

    // One pending change at a time.
    await this.tokenRepository.delete({ userId: user.id, usedAt: IsNull() });

    const token = createVerificationToken();
    await this.tokenRepository.save(
      this.tokenRepository.create({
        userId: user.id,
        newEmail: normalized,
        tokenHash: this.hashToken(token),
        expiresAt: new Date(Date.now() + TOKEN_TTL_MS),
        usedAt: null,
      }),
    );

    await recordSecurityEvent(this.auditService, this.logger, {
      workspaceId: user.workspaceId,
      actorId: user.id,
      entityType: EntityType.USER,
      entityId: user.id,
      action: AuditAction.UPDATE,
      severity: Severity.WARN,
      meta: { emailChange: 'requested', oldEmail: user.email, newEmail: normalized },
    });

    const confirmUrl = `${this.frontendBaseUrl()}/verify-email?token=${encodeURIComponent(token)}`;

    // Sent to the NEW address — that is the whole point of the check.
    const mail = await this.mailConfirmation(user, normalized, confirmUrl);
    return { email: normalized, mail, message: MAIL_MESSAGES[mail](normalized) };
  }

  private async mailConfirmation(
    user: User,
    normalized: string,
    confirmUrl: string,
  ): Promise<EmailChangeRequested['mail']> {
    try {
      const sent = await this.mailerService.send({
        to: normalized,
        subject: `Confirm your new ${APP_NAME} email address`,
        text: [
          `Hello${user.name ? ` ${user.name}` : ''},`,
          '',
          `A request was made to change the ${APP_NAME} account email to ${normalized}.`,
          `Open this link to confirm it (valid for 24 hours): ${confirmUrl}`,
          '',
          'If this was not you, you can ignore this email — the account keeps its current address.',
        ].join('\n'),
        accountOf: user,
      });

      if (!sent) {
        this.logger.warn('Email change confirmation could not be sent — SMTP is not configured');
        return 'no-mail-server';
      }
      return 'sent';
    } catch (error) {
      this.logger.error(
        `Email change confirmation failed to send: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return 'failed';
    }
  }

  async confirmEmailChange(token: string): Promise<{ email: string }> {
    const record = await this.tokenRepository.findOne({
      where: { tokenHash: this.hashToken(token) },
    });

    if (!record || record.usedAt || record.expiresAt.getTime() < Date.now()) {
      throw new BadRequestException(appError('USER_EMAIL_CONFIRM_LINK_INVALID'));
    }

    // Re-check at confirmation time: the address may have been claimed by
    // someone else between the request and the click.
    const taken = await this.userRepository.findOne({
      where: { email: record.newEmail, id: Not(record.userId) },
      select: {
        id: true,
      },
    });
    if (taken) {
      throw new ConflictException(appError('USER_EMAIL_IN_USE'));
    }

    const user = await this.userRepository.findOne({ where: { id: record.userId } });
    if (!user) {
      throw new BadRequestException(appError('USER_EMAIL_CONFIRM_LINK_INVALID'));
    }

    const oldEmail = user.email;
    user.email = record.newEmail;
    await this.userRepository.save(user);

    record.usedAt = new Date();
    await this.tokenRepository.save(record);

    await recordSecurityEvent(this.auditService, this.logger, {
      workspaceId: user.workspaceId,
      actorId: user.id,
      entityType: EntityType.USER,
      entityId: user.id,
      action: AuditAction.UPDATE,
      severity: Severity.WARN,
      diff: { before: { email: oldEmail }, after: { email: user.email } },
      meta: { emailChange: 'confirmed', oldEmail, newEmail: user.email },
    });

    return { email: user.email };
  }

  private hashToken(token: string): string {
    const secret = requireSecret(
      'EMAIL_CHANGE_TOKEN_SECRET or JWT_SECRET',
      this.configService.get<string>('EMAIL_CHANGE_TOKEN_SECRET'),
      this.configService.get<string>('JWT_SECRET'),
    );
    return hashVerificationToken(token, secret);
  }

  private frontendBaseUrl(): string {
    return (
      this.configService.get<string>('FRONTEND_URL') ||
      this.configService.get<string>('APP_URL') ||
      'http://localhost:3000'
    );
  }
}
