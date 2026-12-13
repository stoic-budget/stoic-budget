'use client';

import Box from '@mui/material/Box';
import Skeleton from '@mui/material/Skeleton';
import Typography from '@mui/material/Typography';
import type React from 'react';
import { DashboardCard } from '@/app/components/dashboard/ui';
import { TextTabs } from '@/app/components/ui/text-tabs';
import { CASH_FLOW_MIN_HEIGHT } from './cash-flow.chart';
import { FOOTER_VALUE_SX, TILES_PANEL_SX } from './cash-flow-panel';

type Text = (key: string, fallback: string) => string;

/** The treemap's default height. */
const TREEMAP_HEIGHT = 320;

/** A tile as CashFlowTile draws it: the label for real, the figures as bars. */
function TileSkeleton({
  label,
  caption,
  footer,
}: {
  label: string;
  caption: boolean;
  footer: boolean;
}): React.JSX.Element {
  return (
    <Box
      data-tile={footer ? 'footer' : 'figure'}
      sx={{
        p: '22px',
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: 2,
        bgcolor: 'background.paper',
      }}
    >
      <Typography sx={{ fontSize: 14, color: 'var(--text-muted)' }}>{label}</Typography>
      <Skeleton
        variant="text"
        width={120}
        sx={{ mt: 0.5, fontSize: 30, lineHeight: 1.2, ...(footer ? FOOTER_VALUE_SX : {}) }}
      />
      {caption ? <Skeleton variant="text" width="70%" sx={{ mt: 0.75, fontSize: 14 }} /> : null}
    </Box>
  );
}

/** The cash-flow tab while its map loads: the tiles and cards in place, the figures as bars. */
export function CashFlowSkeleton({
  text,
  filters,
}: {
  text: Text;
  filters: { compare: boolean; includeTransfers: boolean };
}): React.JSX.Element {
  const tiles: Array<[string, string]> = [
    ['cfIncome', 'Income'],
    ['cfSpending', 'Spending'],
    ['cfNet', 'Net'],
    ['cfSavingsRate', 'Savings rate'],
    ...(filters.includeTransfers
      ? [['cfTransfers', 'Transfers & investments'] as [string, string]]
      : []),
  ];
  return (
    <Box aria-busy sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 3 }}>
      <Box sx={TILES_PANEL_SX}>
        {tiles.map(([key, fallback]) => (
          <TileSkeleton
            key={key}
            label={text(key, fallback)}
            caption={filters.compare && key !== 'cfTransfers'}
            footer={key === 'cfTransfers'}
          />
        ))}
      </Box>
      <DashboardCard title={text('cfSankeyTitle', 'Where the money went')}>
        <Skeleton variant="rounded" height={CASH_FLOW_MIN_HEIGHT} />
      </DashboardCard>
      <DashboardCard
        title={text('cfComparisonTitle', 'By category')}
        subtitle={text('cfTreemapHint', 'Click a category to see its subcategories')}
        action={
          <TextTabs
            value="map"
            onChange={() => {}}
            ariaLabel={text('cfComparisonTitle', 'By category')}
            options={[
              { value: 'map', label: text('cfViewMap', 'Map') },
              { value: 'table', label: text('cfViewTable', 'Table') },
            ]}
          />
        }
      >
        <Skeleton variant="rounded" height={TREEMAP_HEIGHT} />
      </DashboardCard>
    </Box>
  );
}
