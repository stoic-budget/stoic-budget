'use client';

import Box from '@mui/material/Box';
import type React from 'react';
import { useIntlayer } from '@/app/i18n';
import { type NetWorthDisplay, setNetWorthDisplay } from '../net-worth-display';
import { CheckRow } from './CheckRow';

/** How this viewer likes the chart drawn: an axis from zero, the all-time high. */
export function ChartDisplayOptions({ display }: { display: NetWorthDisplay }): React.JSX.Element {
  const t = useIntlayer('netWorthPage');
  return (
    <Box sx={{ display: 'grid' }}>
      <CheckRow
        label={t.axisFromZero.value}
        checked={display.zeroBaseline}
        onToggle={() => setNetWorthDisplay({ zeroBaseline: !display.zeroBaseline })}
      />
      <CheckRow
        label={t.showAllTimeHigh.value}
        checked={display.allTimeHigh}
        onToggle={() => setNetWorthDisplay({ allTimeHigh: !display.allTimeHigh })}
      />
    </Box>
  );
}
