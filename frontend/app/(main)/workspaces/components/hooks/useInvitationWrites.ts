import toast from 'react-hot-toast';
import { useIntlayer } from '@/app/i18n';
import apiClient from '@/app/lib/api';
import { type ContractInput, checkContract } from '@/app/lib/query-fn-schema';
import { invitationMailNotice } from '../invitation-mail-notice';

/**
 * Inviting someone, or inviting them again (Resend renews the invitation and
 * its link). "Invitation sent" only when the e-mail went out (#1887); otherwise
 * the toast says so and points to the invitation's "Copy link".
 */
export function useInvitationWrites(workspaceId: string | undefined) {
  const t = useIntlayer('workspaceMembers');
  return {
    invite: async (action: 'invite' | 'resend', body: ContractInput<'InviteMemberBody'>) => {
      const url = `/workspaces/${workspaceId}/invitations`;
      const response = await apiClient.post(url, body);
      const answer = await checkContract('InvitationSent', response.data, url);
      const notice = invitationMailNotice(answer, {
        noMailServer: t.mailNotice[action].noMailServer.value,
        mailFailed: t.mailNotice[action].mailFailed.value,
        copyLink: t.pending.copyLink.value,
        pending: t.pending.title.value,
      });
      if (notice) toast.error(notice, { duration: 15000 });
      else toast.success((action === 'invite' ? t.toasts.inviteSent : t.toasts.inviteResent).value);
    },
  };
}
