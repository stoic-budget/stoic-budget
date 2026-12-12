import { Box } from '@mui/material';
import type React from 'react';
import { Download } from '@/app/components/icons';

/** The file page's Download button: shown only to those the server lets download the file. */
export function FileDownloadButton({
  onClick,
  title,
  label,
}: {
  onClick: () => void;
  title: string;
  label: React.ReactNode;
}): React.JSX.Element {
  return (
    <Box
      component="button"
      type="button"
      onClick={onClick}
      title={title}
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 1,
        border: '1px solid var(--border-color)',
        bgcolor: 'background.paper',
        px: 1.5,
        py: 1,
        fontSize: 14,
        fontWeight: 500,
        color: 'var(--foreground)',
        cursor: 'pointer',
        '&:hover': { bgcolor: 'var(--muted)' },
      }}
    >
      <Download style={{ width: 16, height: 16 }} />
      {label}
    </Box>
  );
}
