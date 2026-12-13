const DESKTOP = '@media (min-width: 1024px)';

/**
 * The figures of the period. Below 1024px, one card each. From there up, one
 * panel: four columns split by hairlines, and the transfers as a line under
 * them, since they are part of none of the four.
 */
export const TILES_PANEL_SX = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr)',
  gap: 2,
  [DESKTOP]: {
    gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
    gap: 0,
    border: '1px solid',
    borderColor: 'var(--border)',
    borderRadius: 2,
    bgcolor: 'var(--card-bg)',
    '& > [data-tile]': { border: 0, borderRadius: 0, bgcolor: 'transparent' },
    '& > [data-tile] + [data-tile="figure"]': {
      borderLeftStyle: 'solid',
      borderLeftWidth: '1px',
      borderColor: 'var(--border)',
    },
    '& > [data-tile="footer"]': {
      gridColumn: '1 / -1',
      display: 'flex',
      flexWrap: 'wrap',
      alignItems: 'baseline',
      columnGap: 1.5,
      py: '14px',
      borderTopStyle: 'solid',
      borderTopWidth: '1px',
      borderColor: 'var(--border)',
    },
  },
} as const;

/** The transfers line's amount: smaller than the four figures above it. */
export const FOOTER_VALUE_SX = { [DESKTOP]: { mt: 0, fontSize: 18 } } as const;

/** Words only the panel needs: on a phone the transfers card stays as it was. */
export const FOOTER_NOTE_SX = {
  display: 'none',
  [DESKTOP]: { display: 'block' },
  fontSize: 14,
  color: 'var(--text-muted)',
} as const;
