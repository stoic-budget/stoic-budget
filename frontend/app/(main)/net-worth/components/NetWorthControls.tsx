'use client';

import Badge from '@mui/material/Badge';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Popover from '@mui/material/Popover';
import type React from 'react';
import { useState } from 'react';
import { SlidersHorizontal } from '@/app/components/icons';
import { joinSummary, PageTitle } from '@/app/components/ui/page-title';
import { TextTabs } from '@/app/components/ui/text-tabs';
import { useIntlayer } from '@/app/i18n';
import type { NetWorthAssetLine, NetWorthCustomRange, NetWorthView } from '../hooks/useNetWorth';
import { useNetWorthDisplay } from '../net-worth-display';
import { AccountFilter } from './AccountFilter';
import { ChartDisplayOptions } from './ChartDisplayOptions';
import { CustomRange } from './CustomRange';

interface NetWorthControlsProps {
  currency: string;
  custom: NetWorthCustomRange | null;
  view: NetWorthView;
  /** The window the answer covers, so the custom picker opens on it. */
  window: NetWorthCustomRange | null;
  lines: NetWorthAssetLine[] | null;
  excluded: string[];
  denominate: 'XAU' | null;
  setCustom: (custom: NetWorthCustomRange | null) => void;
  setView: (view: NetWorthView) => void;
  setExcluded: (ids: string[]) => void;
  setDenominate: (metal: 'XAU' | null) => void;
}

/**
 * The page's header: its name, what it shows now, and one button. Everything
 * that changes how the figure is drawn rather than which window it covers
 * (the unit, the shape, the axis, the lines counted, two dates of one's own)
 * waits behind that button, so the page opens on the number, not on controls.
 */
export function NetWorthControls(props: NetWorthControlsProps): React.JSX.Element {
  const t = useIntlayer('netWorthPage');
  const display = useNetWorthDisplay();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const { currency, custom, view, denominate, excluded } = props;
  // The window's own tabs sit under the chart; the title names only what they cannot show.
  const summary = custom ? `${custom.from} – ${custom.to}` : null;

  return (
    <Box
      sx={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: 2,
        justifyContent: 'flex-end',
        alignItems: 'center',
        mb: 3,
      }}
    >
      <PageTitle
        path="/net-worth"
        summary={joinSummary([summary, denominate && t.ouncesOfGold.value])}
      />
      <Badge badgeContent={excluded.length} color="primary">
        <Button
          size="small"
          variant="outlined"
          startIcon={<SlidersHorizontal size={16} />}
          sx={{ textTransform: 'none' }}
          aria-haspopup="dialog"
          aria-expanded={anchor !== null}
          onClick={event => setAnchor(event.currentTarget)}
        >
          {t.displayOptions}
        </Button>
      </Badge>

      <Popover
        open={anchor !== null}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { sx: { width: 340, maxWidth: 'calc(100vw - 32px)', p: 3 } } }}
      >
        {/* Sections apart by air, not lines. */}
        <Box sx={{ display: 'grid', gap: 3 }}>
          <TextTabs
            value={denominate ? 'XAU' : 'money'}
            onChange={next => props.setDenominate(next === 'money' ? null : 'XAU')}
            options={[
              { value: 'money', label: currency },
              { value: 'XAU', label: t.ouncesOfGold.value },
            ]}
            ariaLabel={t.ouncesOfGold.value}
          />
          <TextTabs<NetWorthView>
            value={view}
            onChange={props.setView}
            options={[
              { value: 'performance', label: t.viewPerformance.value },
              { value: 'breakdown', label: t.viewBreakdown.value },
            ]}
            ariaLabel={t.viewPerformance.value}
          />
          <ChartDisplayOptions display={display} />
          <CustomRange
            value={custom}
            fallback={props.window}
            onChange={props.setCustom}
            labels={{
              custom: t.rangeCustom.value,
              from: t.rangeFrom.value,
              to: t.rangeTo.value,
            }}
          />
          {props.lines && props.lines.length > 0 && (
            <AccountFilter
              lines={props.lines}
              excluded={excluded}
              onChange={props.setExcluded}
              labels={{ accounts: t.accountsFilter.value, showAll: t.accountsShowAll.value }}
            />
          )}
        </Box>
      </Popover>
    </Box>
  );
}
