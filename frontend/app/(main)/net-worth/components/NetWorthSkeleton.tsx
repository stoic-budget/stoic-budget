'use client';

import Box from '@mui/material/Box';
import Skeleton from '@mui/material/Skeleton';
import type { SxProps, Theme } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import type React from 'react';
import { useIntlayer } from '@/app/i18n';
import { cardSx } from './net-worth-ui';

const LINE_KEYS = ['line-0', 'line-1', 'line-2', 'line-3'];
const TILE_KEYS = ['tile-0', 'tile-1', 'tile-2', 'tile-3', 'tile-4'];

/** A bar the height of a line of `variant` text. */
function Bar({
  width,
  variant = 'body2',
  sx,
}: {
  width: number | string;
  variant?: 'body1' | 'body2';
  sx?: SxProps<Theme>;
}): React.JSX.Element {
  return (
    <Typography variant={variant} sx={sx}>
      <Skeleton variant="text" width={width} />
    </Typography>
  );
}

/**
 * The page while the figures load, in the shape it opens in: the total over
 * its chart with the figures at its foot, and the breakdown card with a few lines.
 */
export function NetWorthSkeleton(): React.JSX.Element {
  const t = useIntlayer('netWorthPage');
  return (
    <Box aria-busy sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Box sx={cardSx}>
        <Bar width={220} sx={{ fontSize: { xs: 36, sm: 44 }, lineHeight: 1.1 }} />
        <Bar width={240} sx={{ mt: 1 }} />
        <Box sx={{ mt: 2 }}>
          <div className="seneca-chart__box">
            <Skeleton variant="rounded" height="100%" />
          </div>
          <div className="seneca-chart__footer">
            <Skeleton variant="text" width={90} />
            <Skeleton variant="text" width={90} />
          </div>
          <Bar width={260} sx={{ mt: 1.5 }} />
        </Box>
        <Box
          sx={{
            mt: 3,
            pt: 3,
            borderTop: '1px solid',
            borderColor: 'divider',
            display: 'grid',
            gridTemplateColumns: {
              xs: 'repeat(2, minmax(0, 1fr))',
              md: 'repeat(5, minmax(0, 1fr))',
            },
            columnGap: 3,
            rowGap: 2.5,
          }}
        >
          {TILE_KEYS.map(key => (
            <Box key={key}>
              <Bar width={70} />
              <Bar width={100} sx={{ fontSize: 20 }} />
            </Box>
          ))}
        </Box>
      </Box>

      <Box sx={cardSx}>
        <Typography sx={{ fontSize: 14, color: 'text.secondary', mb: 2.5 }}>
          {t.changeTitle}
        </Typography>
        {LINE_KEYS.map(key => (
          <Box key={key} sx={{ display: 'flex', justifyContent: 'space-between', py: 0.5 }}>
            <Bar width={140} />
            <Bar width={80} />
          </Box>
        ))}
      </Box>
    </Box>
  );
}
