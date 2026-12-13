import type { Theme } from '@mui/material/styles';
import { tokens } from '@/lib/theme-tokens';

type ThemeProps = { theme: Theme };

/** MUI tints warning and info so faintly that on our light card the box is gone. */
export const alertRoot = {
  borderRadius: tokens.radius.md,
  fontSize: '13px',
  variants: (['warning', 'info'] as const).map(severity => ({
    props: { variant: 'standard' as const, severity },
    style: ({ theme }: ThemeProps) =>
      theme.palette.mode === 'light'
        ? {
            backgroundColor: `var(--color-${severity}-soft-bg)`,
            color: `var(--color-${severity}-soft-text)`,
            boxShadow: `inset 0 0 0 1px var(--color-${severity}-soft-border)`,
          }
        : {},
  })),
};

/** Ochre carries dark text, so its hover goes lighter: the usual darker step is 3:1. */
export const warningButton = {
  props: { variant: 'contained' as const, color: 'warning' as const },
  style: ({ theme }: ThemeProps) =>
    theme.palette.mode === 'light'
      ? { '&:hover': { backgroundColor: theme.palette.warning.light } }
      : {},
};

/** A text button's label is text: it takes the accent that stays readable on soft fills. */
export const primaryTextButton = {
  props: { variant: 'text' as const, color: 'primary' as const },
  style: { color: 'var(--primary-text)' },
};

export const buttonTones = [warningButton, primaryTextButton];
