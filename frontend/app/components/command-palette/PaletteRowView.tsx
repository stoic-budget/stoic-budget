'use client';

import Box from '@mui/material/Box';
import { alpha } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import { useEffect, useRef } from 'react';
import { PrivateAmount } from '@/app/components/ui/private-amount';
import { useLocale } from '@/app/i18n';
import { formatMoney } from '@/app/lib/format-money';
import { usePayeeName } from '@/app/lib/use-payee-name';
import { formatStoredDate } from '@/app/lib/user-format-store';
import { tokens } from '@/lib/theme-tokens';
import { ShortcutHint } from './ShortcutHint';
import { KIND_ICONS, type PaletteRow } from './use-palette-sections';

/**
 * A div, not a button: a focusable row would pull focus out of the input and
 * break the `aria-activedescendant` the listbox pattern relies on.
 */
export function PaletteRowView({
  row,
  active,
  onHover,
  onSelect,
}: {
  row: PaletteRow;
  active: boolean;
  onHover: () => void;
  onSelect: () => void;
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const { locale } = useLocale();
  const payeeName = usePayeeName();

  // The keyboard cursor has to stay in view. A row the pointer made active is
  // already visible; scrolling it would slide another row under the pointer
  // between mousedown and mouseup, and the click would land on neither.
  useEffect(() => {
    if (active && !ref.current?.matches(':hover')) {
      // jsdom has no scrollIntoView, and neither do some embedded webviews.
      ref.current?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [active]);

  const icon = row.kind === 'command' ? row.command.icon : KIND_ICONS[row.result.kind];
  // A row whose file named no payee reads as it does in the transactions list (#2170).
  const label =
    row.kind === 'command'
      ? row.command.label
      : row.result.kind === 'transaction'
        ? payeeName(row.result.title)
        : row.result.title;
  // A found row says its day and account first: five rows of one café differ by nothing else.
  const found = row.kind === 'result' ? row.result.transaction : null;
  const subtitle =
    row.kind === 'result'
      ? [found && formatStoredDate(found.date, locale), found?.account, row.result.subtitle]
          .filter(Boolean)
          .join(' · ') || null
      : null;
  const binding = row.kind === 'command' ? row.command.binding : undefined;
  const hint = row.kind === 'command' ? row.command.hint : undefined;

  return (
    <Box
      ref={ref}
      id={`command-palette-row-${row.id}`}
      role="option"
      aria-selected={active}
      onMouseMove={onHover}
      onClick={onSelect}
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1.5,
        px: 1.5,
        py: 1,
        mx: 1,
        borderRadius: tokens.radius.md,
        cursor: 'pointer',
        color: 'text.primary',
        // A neutral wash alone marks the cursor — no coloured edge.
        bgcolor: active ? theme => alpha(theme.palette.text.primary, 0.1) : 'transparent',
      }}
    >
      <Box sx={{ display: 'grid', placeItems: 'center', flexShrink: 0, color: 'text.secondary' }}>
        {icon}
      </Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography
          sx={{
            fontSize: 14,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {label}
        </Typography>
        {subtitle && (
          <Typography
            sx={{
              fontSize: 12,
              color: 'text.secondary',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {subtitle}
          </Typography>
        )}
      </Box>
      {found && (
        <Typography sx={{ fontSize: 13, flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
          <PrivateAmount>{formatMoney(found.amount, found.currency, locale)}</PrivateAmount>
        </Typography>
      )}
      {binding && <ShortcutHint binding={binding} />}
      {hint && !binding && (
        <Typography sx={{ fontSize: 13, color: 'text.secondary', flexShrink: 0 }}>
          {hint}
        </Typography>
      )}
    </Box>
  );
}
