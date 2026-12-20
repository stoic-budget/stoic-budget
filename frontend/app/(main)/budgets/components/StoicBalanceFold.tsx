'use client';

import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Typography from '@mui/material/Typography';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { ChevronDown, ChevronRight } from '@/app/components/icons';
import { useIntlayer } from '@/app/i18n';
import { tokens } from '@/lib/theme-tokens';
import {
  STOIC_CLASSES,
  type StoicTotals,
  toShares,
  useStoicBalance,
} from '../hooks/useStoicBalance';
import { useClassText } from '../hooks/useStoicClassText';
import { StoicBalance } from './StoicBalance';

const STORAGE_KEY = 'budgets.stoic-balance-open';

/** The two biggest classes of what was spent, as one line: "Necessity 54 % · Leisure 21 %". */
export function stoicSummary(actual: StoicTotals, names: Record<string, string>): string {
  const shares = toShares(actual);
  return STOIC_CLASSES.filter(stoicClass => shares[stoicClass] >= 1)
    .sort((a, b) => shares[b] - shares[a])
    .slice(0, 2)
    .map(stoicClass => `${names[stoicClass]} ${Math.round(shares[stoicClass])} %`)
    .join(' · ');
}

const remembered = (): boolean => {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
};

/**
 * The Stoic balance below the budget list: a line with the split, opened on
 * tap, remembered. Advice links into it (`?focus=stoic:…`, `category:…`), so those
 * open it; `?month=` alone is a link to the list and leaves it folded.
 */
export function StoicBalanceFold(): React.JSX.Element | null {
  const { t, names } = useClassText();
  const fold = useIntlayer('stoicBalanceFold');
  const { balance } = useStoicBalance();
  const params = useSearchParams();
  const deepLinked = /^(stoic|category):/.test(params?.get('focus') ?? '');
  const [open, setOpen] = useState(() => deepLinked || remembered());
  if (!balance || balance.categories.length === 0) {
    return null;
  }
  const toggle = () => {
    setOpen(!open);
    try {
      window.localStorage.setItem(STORAGE_KEY, open ? '0' : '1');
    } catch {
      // Not remembered; it still opens and closes.
    }
  };
  const current = balance.missing.length > 0 ? undefined : balance.months[0];
  const summary = current ? stoicSummary(current.actual, names) : '';

  return (
    <Box sx={{ mt: 3 }}>
      <ButtonBase
        onClick={toggle}
        aria-expanded={open}
        sx={{
          width: '100%',
          justifyContent: 'flex-start',
          textAlign: 'left',
          gap: 1.5,
          p: 2,
          mb: open ? 1.5 : 0,
          borderRadius: tokens.radius.lg,
          border: '1px solid',
          borderColor: 'divider',
          bgcolor: 'background.paper',
        }}
      >
        {open ? <ChevronDown size={18} aria-hidden /> : <ChevronRight size={18} aria-hidden />}
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 500 }}>
            {open ? fold.hide.value : t.stoicTitle.value}
            {open || !summary ? null : (
              <Box component="span" sx={{ color: 'text.secondary', fontWeight: 400 }}>
                {' · '}
                {summary}
              </Box>
            )}
          </Typography>
          {open ? null : (
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              {t.stoicSubtitle.value}
            </Typography>
          )}
        </Box>
      </ButtonBase>
      {open ? <StoicBalance /> : null}
    </Box>
  );
}
