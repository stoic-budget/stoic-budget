'use client';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import type React from 'react';
import { useIntlayer } from '@/app/i18n';
import { tokens } from '@/lib/theme-tokens';
import { usePluginState } from '../hooks/usePluginState';
import type { SwitchKey } from '../types';

/** Shown at the top of a plugin's or integration's drawer while it is switched off. */
export function PluginOffBanner({
  plugin,
  message,
}: {
  plugin: SwitchKey;
  message: React.ReactNode;
}): React.JSX.Element | null {
  const t = useIntlayer('pluginsPage');
  const { isEnabled, setEnabled, canToggle, pending } = usePluginState();

  if (isEnabled(plugin)) {
    return null;
  }

  return (
    <Box
      role="status"
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1.5,
        p: '12px 12px 12px 16px',
        borderRadius: tokens.radius.md,
        background: 'var(--surface-soft)',
      }}
    >
      <Box
        aria-hidden
        sx={{
          flexShrink: 0,
          width: 6,
          height: 6,
          borderRadius: '50%',
          background: 'var(--attention)',
        }}
      />
      <Typography sx={{ flex: 1, fontSize: 13, color: 'var(--foreground)' }}>
        {message} {canToggle ? null : t.askAdmin}
      </Typography>
      {canToggle ? (
        <Button
          size="small"
          variant="contained"
          disabled={pending === plugin}
          onClick={() => void setEnabled(plugin, true)}
        >
          {t.enable}
        </Button>
      ) : null}
    </Box>
  );
}
