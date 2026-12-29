'use client';

import { Box } from '@mui/material';
import { useTheme } from 'next-themes';
import { tokens } from '@/lib/theme-tokens';

/** A form field with its label permanently above it; a disabled control in it sits on a soft fill. */
export function Field({
  htmlFor,
  label,
  compact = false,
  children,
}: {
  htmlFor: string;
  label: string;
  compact?: boolean;
  children: React.ReactNode;
}): React.ReactElement {
  const { resolvedTheme } = useTheme();
  const c = resolvedTheme === 'dark' ? tokens.dark.color : tokens.color;
  return (
    <Box
      sx={{
        // A locked field keeps its figure in ink; only the soft fill says it cannot change.
        '& .MuiInputBase-root.Mui-disabled': { bgcolor: 'var(--surface-soft)' },
        '& .Mui-disabled, & .Mui-disabled input': {
          color: 'var(--foreground)',
          WebkitTextFillColor: 'var(--foreground)',
        },
      }}
    >
      <Box
        component="label"
        htmlFor={htmlFor}
        sx={{
          display: 'block',
          mb: compact ? 0.5 : 0.75,
          fontSize: compact ? 13 : 14,
          fontWeight: 500,
          color: c.ink700,
        }}
      >
        {label}
      </Box>
      {children}
    </Box>
  );
}

/**
 * A line-item cell in compact mode: no fill and no box, just a hairline under
 * the value that turns green on focus, so a list of items reads as a table.
 */
export function FlatLineInput(
  props: React.InputHTMLAttributes<HTMLInputElement> & { align?: 'left' | 'right' },
): React.ReactElement {
  const { align = 'left', ...inputProps } = props;
  return (
    <Box
      component="input"
      {...inputProps}
      sx={{
        width: '100%',
        height: 30,
        px: 0.5,
        border: 'none',
        borderBottom: '1px solid var(--border)',
        borderRadius: 0,
        bgcolor: 'transparent',
        color: 'text.primary',
        font: 'inherit',
        fontSize: 13,
        textAlign: align,
        outline: 'none',
        fontVariantNumeric: align === 'right' ? 'tabular-nums' : undefined,
        transition: 'border-color 120ms ease',
        '&:hover': { borderBottomColor: 'text.secondary' },
        '&:focus': { borderBottomColor: 'primary.main' },
      }}
    />
  );
}
