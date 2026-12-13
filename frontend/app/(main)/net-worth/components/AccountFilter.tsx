'use client';

import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import type { NetWorthAssetLine } from '../hooks/useNetWorth';
import { CheckRow } from './CheckRow';
import { plainLineName } from './net-worth-ui';

interface AccountFilterProps {
  lines: NetWorthAssetLine[];
  excluded: string[];
  onChange: (ids: string[]) => void;
  labels: { accounts: string; showAll: string };
}

/**
 * Which lines the page counts.
 *
 * A flat or a pension locked away for twenty years is most of the number and
 * none of the movement; taking it off is the difference between a chart that
 * answers "how am I doing this month" and one that only says "I own a house".
 */
export function AccountFilter({
  lines,
  excluded,
  onChange,
  labels,
}: AccountFilterProps): React.JSX.Element | null {
  if (lines.length === 0) {
    return null;
  }

  const toggle = (id: string): void =>
    onChange(excluded.includes(id) ? excluded.filter(other => other !== id) : [...excluded, id]);

  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>{labels.accounts}</Typography>
        {excluded.length > 0 && (
          <Box
            component="button"
            type="button"
            onClick={() => onChange([])}
            sx={{
              border: 0,
              background: 'none',
              p: 0,
              font: 'inherit',
              fontSize: 13,
              color: 'var(--primary-text)',
              cursor: 'pointer',
            }}
          >
            {labels.showAll}
          </Box>
        )}
      </Box>
      {/* The side padding keeps the rows' hover fill inside the scroll box. */}
      <Box sx={{ display: 'grid', maxHeight: 260, overflowY: 'auto', mt: 1, px: 1, mx: -1 }}>
        {lines.map(line => (
          <CheckRow
            key={line.id}
            label={plainLineName(line.name)}
            checked={!excluded.includes(line.id)}
            onToggle={() => toggle(line.id)}
          />
        ))}
      </Box>
    </Box>
  );
}
