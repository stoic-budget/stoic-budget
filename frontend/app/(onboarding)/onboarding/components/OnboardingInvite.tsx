'use client';

import { Box, Button, TextField } from '@mui/material';
import { useState } from 'react';
import { useIntlayer } from '@/app/i18n';
import { useJoinByInvitation } from '../hooks/useJoinByInvitation';
import type { SupportedLocale } from '../useOnboardingWizard';

interface OnboardingInviteProps {
  locale: SupportedLocale;
  timeZone: string | null;
}

/** For someone who was invited: paste the link and join, instead of setting up a workspace. */
export function OnboardingInvite({ locale, timeZone }: OnboardingInviteProps) {
  const t = useIntlayer('onboardingInvite');
  const [open, setOpen] = useState(false);
  const [pasted, setPasted] = useState('');
  const { join, joining, error } = useJoinByInvitation(
    { locale, timeZone },
    { invalid: t.invalid.value, failed: t.failed.value },
  );

  if (!open) {
    return (
      <Button
        variant="text"
        aria-expanded={false}
        onClick={() => setOpen(true)}
        sx={{ alignSelf: 'flex-start', px: 0, minHeight: 48, color: 'var(--link)' }}
      >
        {t.toggle.value}
      </Button>
    );
  }

  return (
    <Box
      component="form"
      onSubmit={event => {
        event.preventDefault();
        void join(pasted);
      }}
      sx={{ display: 'flex', gap: 1.5, alignItems: 'flex-start' }}
    >
      <TextField
        autoFocus
        fullWidth
        value={pasted}
        onChange={event => setPasted(event.target.value)}
        label={t.label.value}
        error={error !== ''}
        helperText={error || undefined}
        slotProps={{ formHelperText: { role: 'alert' } }}
        disabled={joining}
        sx={{ '& .MuiInputBase-root': { minHeight: 48, fontSize: 16 } }}
      />
      <Button
        type="submit"
        variant="contained"
        disabled={joining || pasted.trim() === ''}
        sx={{ minHeight: 48 }}
      >
        {t.join.value}
      </Button>
    </Box>
  );
}
