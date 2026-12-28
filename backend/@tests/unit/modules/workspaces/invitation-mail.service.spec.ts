// The template is TSX; what it renders is not what this spec is about.
vi.mock('../../../../src/emails/workspace-invitation.email', () => ({
  WorkspaceInvitationEmail: () => null,
  workspaceInvitationEmailText: () => 'invitation',
}));
vi.mock('@react-email/render', () => ({ render: async () => '<p>invitation</p>' }));

import { WorkspaceRole } from '@/entities';
import type { MailerService } from '@/modules/mailer/mailer.service';
import { InvitationMailService } from '@/modules/workspaces/invitation-mail.service';

const INVITEE = 'member-1@example.com';
const params = {
  workspaceId: 'ws-1',
  email: INVITEE,
  workspaceName: 'ACME Household',
  invitationLink: 'https://budget.example.co.il/invite/token-1',
  invitedBy: 'Member One',
  role: WorkspaceRole.MEMBER,
};

/**
 * #1887: the invitation answer says whether its e-mail went out, so the page
 * never claims "Invitation sent" when nothing left the server.
 */
describe('InvitationMailService', () => {
  const send = vi.fn();
  const service = new InvitationMailService({ send } as unknown as MailerService);

  // A braced body: a function returned from beforeEach runs as its cleanup.
  beforeEach(() => {
    send.mockReset();
  });

  it('says sent when the mail server took it, through the workspace it is about', async () => {
    send.mockResolvedValue(true);

    await expect(service.send(params)).resolves.toBe('sent');
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceId: 'ws-1', to: INVITEE }),
    );
  });

  it('says no-mail-server when no SMTP is set up', async () => {
    send.mockResolvedValue(false);

    await expect(service.send(params)).resolves.toBe('no-mail-server');
  });

  it('says failed, without throwing, when the mail server refuses it', async () => {
    send.mockRejectedValue(new Error('550 mailbox unavailable'));

    await expect(service.send(params)).resolves.toBe('failed');
  });
});
