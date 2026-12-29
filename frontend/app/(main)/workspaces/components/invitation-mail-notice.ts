import type { InvitationSent } from '@/app/lib/contracts';

/** `{email}` is the invitee, `{copyLink}` and `{pending}` the labels of that button and list. */
export type InvitationMailTexts = {
  noMailServer: string;
  mailFailed: string;
  copyLink: string;
  pending: string;
};

/**
 * What to tell the person after an invite or a resend when no e-mail went out
 * (#1887); null when it did. The invitation stands, so the text points to its
 * "Copy link" button.
 */
export function invitationMailNotice(
  answer: Pick<InvitationSent, 'mail' | 'invitation'>,
  texts: InvitationMailTexts,
): string | null {
  if (answer.mail === 'sent') return null;
  const values: Record<string, string> = {
    email: answer.invitation.email,
    copyLink: texts.copyLink,
    pending: texts.pending,
  };
  const text = answer.mail === 'failed' ? texts.mailFailed : texts.noMailServer;
  // One pass with a function: an address may hold `$&` or `{pending}` itself.
  return text.replace(/\{(email|copyLink|pending)\}/g, (_, key: string) => values[key] ?? '');
}
