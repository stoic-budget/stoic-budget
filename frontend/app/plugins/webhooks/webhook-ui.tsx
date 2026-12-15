'use client';

import { Box, Typography } from '@mui/material';
import type React from 'react';
import { Copy } from '@/app/components/icons';

/** A list of rows in one card, separated by hairlines. */
export function RowList({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <Box
      sx={{
        border: '1px solid var(--border)',
        borderRadius: '12px',
        background: 'var(--card)',
        '& > * + *': { borderTop: '1px solid var(--border)' },
      }}
    >
      {children}
    </Box>
  );
}

/** A status as text behind a small dot; the dot is sage when `on`, grey when not. */
export function StatusDot({
  on,
  label,
  onClick,
}: {
  on: boolean;
  label: React.ReactNode;
  onClick?: () => void;
}): React.JSX.Element {
  return (
    <Box
      component="button"
      type="button"
      onClick={onClick}
      aria-pressed={onClick ? on : undefined}
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        p: '4px 6px',
        border: 0,
        borderRadius: '8px',
        background: 'none',
        font: 'inherit',
        fontSize: 13,
        color: 'var(--text-muted)',
        cursor: onClick ? 'pointer' : 'default',
        '&:focus-visible': { outline: '2px solid var(--primary)', outlineOffset: 1 },
        '&:hover': onClick ? { background: 'var(--surface-soft)', color: 'var(--foreground)' } : {},
        '&::before': {
          content: '""',
          width: 6,
          height: 6,
          borderRadius: '50%',
          background: on ? 'var(--primary)' : 'var(--cat-tone-other)',
        },
      }}
    >
      {label}
    </Box>
  );
}

/** A quiet icon-only button; `danger` turns terracotta on hover. */
export function IconAction({
  label,
  danger,
  onClick,
  children,
}: {
  label: string;
  danger?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <Box
      component="button"
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      sx={{
        display: 'inline-flex',
        p: '6px',
        border: 0,
        borderRadius: '8px',
        background: 'none',
        color: 'var(--text-muted)',
        cursor: 'pointer',
        '&:focus-visible': { outline: '2px solid var(--primary)', outlineOffset: 1 },
        '&:hover': {
          background: 'var(--surface-soft)',
          color: danger ? 'var(--money-down)' : 'var(--foreground)',
        },
      }}
    >
      {children}
    </Box>
  );
}

/** A value in a soft monospace block with a copy button, e.g. a token or an upload URL. */
export function CodeLine({
  label,
  value,
  copyLabel,
  onCopy,
}: {
  label?: React.ReactNode;
  value: string;
  copyLabel: string;
  onCopy: (value: string) => void;
}): React.JSX.Element {
  return (
    <Box>
      {label ? (
        <Typography sx={{ fontSize: 13, color: 'var(--text-muted)', mb: 0.5 }}>{label}</Typography>
      ) : null}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          p: '8px 8px 8px 12px',
          borderRadius: '8px',
          background: 'var(--surface-soft)',
        }}
      >
        <Typography
          sx={{
            flex: 1,
            minWidth: 0,
            fontFamily: 'monospace',
            fontSize: 12,
            color: 'var(--foreground)',
            wordBreak: 'break-all',
          }}
        >
          {value}
        </Typography>
        <IconAction label={copyLabel} onClick={() => onCopy(value)}>
          <Copy size={14} />
        </IconAction>
      </Box>
    </Box>
  );
}

/** The inline "new …" form's frame. */
export function FormCard({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        gap: 2,
        p: 2,
        borderRadius: '12px',
        border: '1px solid var(--border)',
        background: 'var(--card)',
      }}
    >
      {children}
    </Box>
  );
}
