import toast from 'react-hot-toast';
import { useIntlayer } from '@/app/i18n';
import apiClient from '@/app/lib/api';
import { type ContractInput, checkContract } from '@/app/lib/query-fn-schema';
import { invitationMailNotice } from '../invitation-mail-notice';

/**
 * Inviting someone, from the form or with Resend. "Invitation sent" only when
 * the e-mail went out (#1887); otherwise the toast says so and points to the
 * invitation's "Copy link". An address that already had a pending invitation
 * gets a new link, whichever button sent it, and the toast says the old one
 * stopped working.
 */
export function useInvitationWrites(workspaceId: string | undefined) {
  const t = useIntlayer('workspaceMembers');
  return {
    invite: async (body: ContractInput<'InviteMemberBody'>) => {
      const url = `/workspaces/${workspaceId}/invitations`;
      const response = await apiClient.post(url, body);
      const answer = await checkContract('InvitationSent', response.data, url);
      const texts = answer.renewed ? t.mailNotice.renewed : t.mailNotice.created;
      const notice = invitationMailNotice(answer, {
        noMailServer: texts.noMailServer.value,
        mailFailed: texts.mailFailed.value,
        copyLink: t.pending.copyLink.value,
        pending: t.pending.title.value,
      });
      if (notice) toast.error(notice, { duration: 15000 });
      // Two sentences: give the renewal time to be read.
      else if (answer.renewed) toast.success(t.toasts.inviteRenewed.value, { duration: 8000 });
      else toast.success(t.toasts.inviteSent.value);
    },
  };
}
