'use client';

import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { ChevronLeft } from '@/app/components/icons';
import { useIntlayer } from '@/app/i18n';
import { tokens } from '@/lib/theme-tokens';

/** The background drawer's heading: a back arrow and the title. */
export function BackgroundDrawerTitle({ onClose }: { onClose: () => void }): React.JSX.Element {
  const t = useIntlayer('workspaceOverview');
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
      <button
        type="button"
        onClick={onClose}
        style={{
          borderRadius: tokens.radius.full,
          padding: 8,
          color: 'var(--muted-foreground)',
          background: 'none',
          border: 'none',
          cursor: 'pointer',
        }}
        aria-label={t.background.closeDrawer.value}
      >
        <ChevronLeft size={20} />
      </button>
      <Typography variant="h6" sx={{ fontWeight: 500, color: 'var(--foreground)' }}>
        {t.background.drawerTitle}
      </Typography>
    </Box>
  );
}
