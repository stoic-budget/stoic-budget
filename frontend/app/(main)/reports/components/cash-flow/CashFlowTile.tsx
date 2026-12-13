'use client';

import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import type React from 'react';
import {
  fillTemplateNodes,
  PRIVATE_CLASS,
  PrivateAmount,
} from '@/app/components/ui/private-amount';
import { FOOTER_NOTE_SX, FOOTER_VALUE_SX } from './cash-flow-panel';

/**
 * One figure of the period: label, the amount in whole units (cents in the
 * tooltip), and what it was in the period before — named, not "before". The
 * figure stays ink: spending is not an error. Only Net carries its change, small,
 * terracotta when it fell and sage when it rose. Zero against zero says so in
 * words instead of comparing nothing with nothing.
 */
export function CashFlowTile({
  label,
  value,
  previous,
  nothing,
  showDelta,
  previousLabel,
  vsTemplate,
  formatWhole,
  formatAmount,
  footnote,
}: {
  label: string;
  /** Null while a currency has no rate: the tile shows a dash, not a partial sum. */
  value: number | null;
  previous: number | null;
  nothing: string | null;
  showDelta: boolean;
  previousLabel: string;
  vsTemplate: string;
  formatWhole: (value: number) => string;
  formatAmount: (value: number) => string;
  /** Makes this the line under the panel's columns, with what the figure is left out of. */
  footnote?: string;
}): React.JSX.Element {
  const unknown = value === null;
  const bothZero = value === 0 && (previous === null || previous === 0);
  const delta = previous === null || value === null ? 0 : value - previous;
  let caption: React.ReactNode = null;
  if (unknown) {
    caption = null;
  } else if (bothZero) {
    // Nothing either time: say so where there are words for it, else stay quiet.
    caption = nothing;
  } else if (previous !== null && previousLabel) {
    caption = (
      <>
        {fillTemplateNodes(vsTemplate.replace('{{period}}', previousLabel), {
          amount: formatWhole(previous),
        })}
        {showDelta && Math.round(delta) !== 0 ? (
          <Box
            component="span"
            className={PRIVATE_CLASS}
            sx={{
              ml: 0.75,
              whiteSpace: 'nowrap',
              color: delta < 0 ? 'var(--money-down)' : 'var(--money-up)',
            }}
          >
            {delta > 0 ? '+' : '−'}
            {formatWhole(Math.abs(delta))}
          </Box>
        ) : null}
      </>
    );
  }
  return (
    <Box
      data-tile={footnote ? 'footer' : 'figure'}
      sx={{
        p: '22px',
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: 2,
        bgcolor: 'background.paper',
      }}
    >
      <Typography sx={{ fontSize: 14, color: 'var(--text-muted)' }}>{label}</Typography>
      <Typography
        sx={{
          mt: 0.5,
          fontSize: 30,
          fontWeight: 500,
          lineHeight: 1.2,
          fontVariantNumeric: 'tabular-nums',
          color: 'var(--foreground)',
          ...(footnote ? FOOTER_VALUE_SX : {}),
        }}
      >
        {value === null ? (
          <span>—</span>
        ) : (
          <PrivateAmount title={formatAmount(value)}>{formatWhole(value)}</PrivateAmount>
        )}
      </Typography>
      {caption ? (
        <Typography sx={{ mt: 0.75, fontSize: 14, color: 'var(--text-muted)' }}>
          {caption}
        </Typography>
      ) : null}
      {footnote ? <Typography sx={FOOTER_NOTE_SX}>{footnote}</Typography> : null}
    </Box>
  );
}
