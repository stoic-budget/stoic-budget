'use client';

import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import { useMonthLabel } from '@/app/components/dashboard/use-month-label';
import { ChevronLeft, ChevronRight } from '@/app/components/icons';
import type { StoicMonth } from '../hooks/useStoicBalance';

/** "2026-08" as the date its month starts on, for the locale formatter. */
function monthStart(monthKey: string): Date {
  const [year, month] = monthKey.split('-').map(Number);
  return new Date(year, (month || 1) - 1, 1);
}

/** The month being read, and the arrows that walk the loaded months. */
export function MonthNav({
  months,
  index,
  onChange,
  previousLabel,
  nextLabel,
}: {
  months: StoicMonth[];
  index: number;
  onChange: (index: number) => void;
  previousLabel: string;
  nextLabel: string;
}): React.JSX.Element {
  const label = useMonthLabel(monthStart(months[index].month));
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
      {/* Older months are further down the list, which is newest first. */}
      <IconButton
        size="small"
        aria-label={previousLabel}
        disabled={index >= months.length - 1}
        onClick={() => onChange(index + 1)}
      >
        <ChevronLeft size={18} />
      </IconButton>
      <Typography variant="body2" sx={{ minWidth: 120, textAlign: 'center' }}>
        {label}
      </Typography>
      <IconButton
        size="small"
        aria-label={nextLabel}
        disabled={index <= 0}
        onClick={() => onChange(index - 1)}
      >
        <ChevronRight size={18} />
      </IconButton>
    </Box>
  );
}
