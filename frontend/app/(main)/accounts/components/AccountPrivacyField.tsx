'use client';

import FormControlLabel from '@mui/material/FormControlLabel';
import Switch from '@mui/material/Switch';
import { useWorkspaceMembers } from '@/app/components/transactions/hooks/useWorkspaceMembers';
import { useIntlayer } from '@/app/i18n';
import type { AccountForm } from '../hooks/useAccounts';

interface AccountPrivacyFieldProps {
  form: Pick<AccountForm, 'ownerMemberId' | 'keepPrivate'>;
  onChange: (keepPrivate: boolean) => void;
}

/**
 * "Keep its new transactions private", for the person whose account it is. A
 * household of one has nobody to keep anything from, and another member cannot
 * decide it for the owner, so the switch is only there for the owner.
 */
export function AccountPrivacyField({
  form,
  onChange,
}: AccountPrivacyFieldProps): React.JSX.Element | null {
  const t = useIntlayer('accountPrivacy');
  const members = useWorkspaceMembers();
  const self = members.find(member => member.isSelf);
  if (members.length < 2 || !self || form.ownerMemberId !== self.memberId) {
    return null;
  }
  return (
    <div style={{ display: 'grid', gap: 2 }}>
      <FormControlLabel
        control={
          <Switch
            checked={form.keepPrivate}
            onChange={event => onChange(event.target.checked)}
            slotProps={{ input: { 'aria-describedby': 'account-private-hint' } }}
          />
        }
        label={t.label.value}
      />
      <span id="account-private-hint" style={{ fontSize: 13, color: 'var(--text-muted)' }}>
        {t.hint}
      </span>
    </div>
  );
}
