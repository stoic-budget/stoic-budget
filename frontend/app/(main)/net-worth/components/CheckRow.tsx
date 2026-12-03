'use client';

import Box from '@mui/material/Box';
import type React from 'react';
import { Check } from '@/app/components/icons';

/**
 * One line of a settings list: the name, and a thin check on the right when it
 * is on. Lighter than a column of filled boxes; the whole line is the target.
 */
export function CheckRow({
  label,
  checked,
  onToggle,
}: {
  label: React.ReactNode;
  checked: boolean;
  onToggle: () => void;
}): React.JSX.Element {
  return (
    <Box
      component="button"
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={onToggle}
      sx={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 2,
        width: '100%',
        minHeight: 36,
        px: 1,
        mx: -1,
        boxSizing: 'content-box',
        border: 0,
        borderRadius: '8px',
        background: 'none',
        font: 'inherit',
        fontSize: 14,
        textAlign: 'left',
        color: checked ? 'text.primary' : 'text.secondary',
        cursor: 'pointer',
        '&:hover': { bgcolor: 'var(--surface-soft)' },
        '&:focus-visible': { outline: '2px solid var(--primary)', outlineOffset: -2 },
      }}
    >
      <Box component="span" sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
        {label}
      </Box>
      <Check
        size={16}
        aria-hidden
        color="var(--primary)"
        style={{ flexShrink: 0, visibility: checked ? 'visible' : 'hidden' }}
      />
    </Box>
  );
}
