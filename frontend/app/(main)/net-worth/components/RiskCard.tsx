'use client';

import Box from '@mui/material/Box';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { ChevronDown } from '@/app/components/icons';
import { PrivateAmount } from '@/app/components/ui/private-amount';
import { localizeBalanceAccountName } from '@/app/lib/balance-account-names';
import {
  CAPITAL_ROLES,
  type CapitalRole,
  type NetWorthAssetLine,
  RISK_LEVELS,
  RISKY_ALLOCATION_THRESHOLD,
  type RiskLevel,
} from '../hooks/useNetWorth';
import { plainLineName, WholeMoney } from './net-worth-ui';

interface RiskCardLabels {
  riskyShare: string;
  riskyHint: string;
  unclassified: string;
  riskColumn: string;
  roleColumn: string;
  risk: Record<RiskLevel, string>;
  role: Record<CapitalRole, string>;
}

interface RiskCardProps {
  /** Null while an asset has no exchange rate. */
  riskyPercent: number | null;
  lines: NetWorthAssetLine[];
  currency: string;
  locale: string;
  labels: RiskCardLabels;
  onClassify: (
    accountId: string,
    patch: { capitalRole?: CapitalRole | null; riskLevel?: RiskLevel | null },
  ) => void;
}

/**
 * A value shown as plain text that turns into a menu when clicked: two
 * outlined selects on every line made the card a grid of frames.
 */
function InlineChoice<T extends string>({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  /** What the choice is, for screen readers: "Risk", "Role". */
  label: string;
  value: { key: T | ''; text: string };
  options: Array<{ key: T | ''; text: string }>;
  disabled: boolean;
  onChange: (key: T | '') => void;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  if (disabled) {
    return (
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {value.text}
      </Typography>
    );
  }
  return (
    <>
      <Box
        component="button"
        type="button"
        aria-label={`${label}: ${value.text}`}
        aria-haspopup="menu"
        onClick={event => setAnchor(event.currentTarget)}
        sx={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 0.5,
          p: 0,
          border: 0,
          background: 'none',
          font: 'inherit',
          typography: 'body2',
          color: 'text.secondary',
          cursor: 'pointer',
          textAlign: 'left',
          position: 'relative',
          // The chevron hangs outside the text, so an unhovered choice takes only its words.
          '& svg': { position: 'absolute', left: '100%', opacity: 0, transition: 'opacity 0.15s' },
          '&:hover svg, &:focus-visible svg': { opacity: 0.6 },
        }}
      >
        {value.text}
        <ChevronDown size={14} aria-hidden />
      </Box>
      <Menu anchorEl={anchor} open={anchor !== null} onClose={() => setAnchor(null)}>
        {options.map(option => (
          <MenuItem
            key={option.key || 'none'}
            selected={option.key === value.key}
            onClick={() => {
              setAnchor(null);
              if (option.key !== value.key) {
                onChange(option.key);
              }
            }}
          >
            {option.text}
          </MenuItem>
        ))}
      </Menu>
    </>
  );
}

/** The share in medium or high risk against the 20% limit, as a thin bar with the limit marked. */
function RiskLimitBar({ percent, label, hint }: { percent: number; label: string; hint: string }) {
  const over = percent > RISKY_ALLOCATION_THRESHOLD;
  return (
    <Box sx={{ mb: 4 }}>
      <Typography sx={{ fontSize: 15, fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}>
        {label}: <PrivateAmount>{percent}%</PrivateAmount>
      </Typography>
      <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.25, mb: 1.5 }}>
        {hint}
      </Typography>
      <Box
        role="img"
        aria-label={`${label}: ${percent}% / ${RISKY_ALLOCATION_THRESHOLD}%`}
        sx={{
          position: 'relative',
          height: 6,
          borderRadius: '3px',
          bgcolor: 'var(--icon-badge-bg)',
        }}
      >
        <Box
          sx={{
            height: '100%',
            width: `${Math.min(percent, 100)}%`,
            borderRadius: '3px',
            bgcolor: over ? 'var(--money-down)' : 'var(--money-up)',
          }}
        />
        {/* The limit itself: a tick across the bar and its figure under it. */}
        <Box
          sx={{
            position: 'absolute',
            top: -3,
            bottom: -3,
            left: `${RISKY_ALLOCATION_THRESHOLD}%`,
            width: '1px',
            bgcolor: 'text.secondary',
          }}
        />
        <Typography
          variant="caption"
          sx={{
            position: 'absolute',
            top: 10,
            left: `${RISKY_ALLOCATION_THRESHOLD}%`,
            transform: 'translateX(-50%)',
            color: 'text.secondary',
          }}
        >
          {RISKY_ALLOCATION_THRESHOLD}%
        </Typography>
      </Box>
    </Box>
  );
}

export function RiskCard({
  riskyPercent,
  lines,
  currency,
  locale,
  labels,
  onClassify,
}: RiskCardProps) {
  // An empty line has nothing at risk; rating it can wait until it holds something.
  const held = lines
    .filter(line => line.amount !== 0)
    .sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0));
  if (held.length === 0) {
    return null;
  }

  const riskOptions = [
    { key: '' as const, text: labels.unclassified },
    ...RISK_LEVELS.map(level => ({ key: level, text: labels.risk[level] })),
  ];
  const roleOptions = [
    { key: '' as const, text: labels.unclassified },
    ...CAPITAL_ROLES.map(role => ({ key: role, text: labels.role[role] })),
  ];

  return (
    // The breakdown card is its frame and its tab is its title. One column:
    // the verdict, then each line with its two choices under its name.
    <Box data-attention="card:risk" sx={{ maxWidth: 720 }}>
      {riskyPercent !== null && (
        <RiskLimitBar percent={riskyPercent} label={labels.riskyShare} hint={labels.riskyHint} />
      )}

      {held.map(line => (
        <Box
          key={line.id}
          sx={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1fr) auto',
            columnGap: 3,
            rowGap: 0.25,
            py: 1.25,
            borderTop: '1px solid',
            borderColor: 'divider',
          }}
        >
          <Typography variant="body2" sx={{ minWidth: 0 }} noWrap>
            {plainLineName(localizeBalanceAccountName(line.name, locale))}
          </Typography>
          <Typography
            variant="body2"
            sx={{ fontWeight: 500, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}
          >
            <WholeMoney value={line.amount} currency={currency} locale={locale} />
          </Typography>
          {/* Not set shows the question ("Risk", "Role"), not "Unclassified" twice.
              Cash is the zero-risk anchor, so its risk is shown but locked. */}
          <Box sx={{ display: 'flex', gap: 0.75, alignItems: 'center', minWidth: 0 }}>
            <InlineChoice<RiskLevel>
              label={labels.riskColumn}
              value={{
                key: line.riskLevel ?? '',
                text: line.riskLevel ? labels.risk[line.riskLevel] : labels.riskColumn,
              }}
              options={riskOptions}
              disabled={!line.isClassifiable}
              onChange={key => onClassify(line.id, { riskLevel: key || null })}
            />
            <Typography variant="body2" aria-hidden sx={{ color: 'text.secondary' }}>
              ·
            </Typography>
            <InlineChoice<CapitalRole>
              label={labels.roleColumn}
              value={{
                key: line.capitalRole ?? '',
                text: line.capitalRole ? labels.role[line.capitalRole] : labels.roleColumn,
              }}
              options={roleOptions}
              disabled={!line.isClassifiable}
              onChange={key => onClassify(line.id, { capitalRole: key || null })}
            />
          </Box>
        </Box>
      ))}
    </Box>
  );
}
