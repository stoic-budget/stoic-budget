'use client';

import Box from '@mui/material/Box';
import type React from 'react';

const DOT = {
  info: 'var(--text-muted)',
  warning: 'var(--attention)',
  error: 'var(--money-down)',
} as const;

/** A notice as a line of text with a dot: no tinted block around it. */
export function NoticeLine({
  tone = 'info',
  action,
  children,
}: {
  tone?: keyof typeof DOT;
  action?: React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <Box
      role={tone === 'error' ? 'alert' : undefined}
      data-tone={tone}
      sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', columnGap: 1.25 }}
    >
      <Box
        component="span"
        aria-hidden
        sx={{
          width: 8,
          height: 8,
          mt: '6px',
          borderRadius: '50%',
          bgcolor: DOT[tone],
          flexShrink: 0,
        }}
      />
      <Box
        sx={{
          flex: '1 1 240px',
          minWidth: 0,
          fontSize: 14,
          color: 'var(--foreground)',
          // A long ticker or account name breaks instead of widening a phone.
          overflowWrap: 'anywhere',
        }}
      >
        {children}
      </Box>
      {action}
    </Box>
  );
}
