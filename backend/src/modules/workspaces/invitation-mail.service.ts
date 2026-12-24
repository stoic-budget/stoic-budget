import { Injectable, Logger } from '@nestjs/common';
import { render } from '@react-email/render';
import * as React from 'react';
import type { InvitationSent } from '../../contracts';
import {
  invitationRoleKey,
  renderInvitation,
} from '../../emails/workspace-invitation.translations';
import type { User, WorkspaceRole } from '../../entities';
import { MailerService } from '../mailer/mailer.service';

/** What became of the invitation e-mail; the invitation itself stands either way. */
export type InvitationMail = InvitationSent['mail'];

export interface InvitationMailParams {
  /** The workspace invited to; its SMTP server sends the mail. */
  workspaceId: string;
  email: string;
  workspaceName: string;
  invitationLink: string;
  invitedBy?: string | null;
  role?: WorkspaceRole | null;
  user?: User;
}

/**
 * Mails a workspace invitation and says whether it went out (#1887), so the
 * page does not claim "Invitation sent" on a server that sends no mail.
 */
@Injectable()
export class InvitationMailService {
  private readonly logger = new Logger(InvitationMailService.name);

  constructor(private readonly mailerService: MailerService) {}

  async send(params: InvitationMailParams): Promise<InvitationMail> {
    // The invitee usually has no account yet, so the inviter's locale is the
    // only signal we have for which language to write in.
    const locale = params.user?.locale ?? 'en';
    const roleLabel = params.role ? renderInvitation(locale, invitationRoleKey(params.role)) : null;
    const content = {
      workspaceName: params.workspaceName,
      invitationLink: params.invitationLink,
      invitedBy: params.invitedBy,
      roleLabel,
      locale,
    };

    try {
      const { WorkspaceInvitationEmail, workspaceInvitationEmailText } = await import(
        '../../emails/workspace-invitation.email'
      );
      const sent = await this.mailerService.send({
        workspaceId: params.workspaceId,
        to: params.email,
        subject: renderInvitation(locale, 'subject', { workspace: params.workspaceName }),
        html: await render(React.createElement(WorkspaceInvitationEmail, content)),
        text: workspaceInvitationEmailText(content),
      });
      return sent ? 'sent' : 'no-mail-server';
    } catch (error) {
      this.logger.warn(
        `Failed to send the invitation email over SMTP: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return 'failed';
    }
  }
}
