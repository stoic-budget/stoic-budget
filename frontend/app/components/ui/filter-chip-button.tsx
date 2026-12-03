'use client';

import Chip from '@mui/material/Chip';
import type { MouseEventHandler, ReactNode } from 'react';
import { forwardRef } from 'react';

type FilterChipButtonProps = {
  children: ReactNode;
  active?: boolean;
  disabled?: boolean;
  onClick?: MouseEventHandler<HTMLElement>;
  className?: string;
  style?: React.CSSProperties;
  type?: 'button' | 'submit' | 'reset';
  'aria-pressed'?: boolean;
  'aria-label'?: string;
  id?: string;
};

export const FilterChipButton = forwardRef<HTMLDivElement, FilterChipButtonProps>(
  ({ children, active = false, className, disabled, onClick, style, ...props }, ref) => {
    return (
      <Chip
        ref={ref}
        label={children}
        clickable={!disabled}
        disabled={disabled}
        onClick={onClick as MouseEventHandler<HTMLDivElement> | undefined}
        variant="outlined"
        size="small"
        className={className}
        style={style}
        // Token colours, not MUI's primary: a chosen chip is a soft sage tile with
        // ink text in both themes, an unchosen one a hairline with muted text.
        sx={{
          height: 28,
          px: 0.5,
          fontSize: 13,
          fontWeight: 500,
          borderColor: active ? 'var(--primary)' : 'var(--border)',
          bgcolor: active ? 'var(--primary-50)' : 'transparent',
          color: active ? 'var(--foreground)' : 'var(--text-muted)',
          // Tripled class and !important: the light theme's global button hover
          // (_globals.scss) would otherwise paint over the chosen tile.
          '&&&.MuiChip-clickable:hover, &&&.Mui-focusVisible': {
            bgcolor: `var(${active ? '--primary-50' : '--surface-soft'}) !important`,
            color: 'var(--foreground)',
          },
        }}
        {...(props as object)}
      />
    );
  },
);

FilterChipButton.displayName = 'FilterChipButton';
