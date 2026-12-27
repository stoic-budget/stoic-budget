'use client';

import Box from '@mui/material/Box';
import FormControlLabel from '@mui/material/FormControlLabel';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Typography from '@mui/material/Typography';
import type React from 'react';
import type { CryptoCoinCandidate } from '@/app/lib/contracts';
import { formatCoinPrice } from './coin-price';
import { TokenIcon } from './TokenIcon';

type CoinCandidateListProps = {
  candidates: readonly CryptoCoinCandidate[];
  selected: string | null;
  onSelect: (id: string) => void;
  locale: string;
  /** "Choose the coin for TON": the group's name for a screen reader. */
  label: string;
  unranked: string;
};

/**
 * The coins a ticker may mean, each with what tells them apart: the logo, the name,
 * CoinGecko's own ticker, the place by market cap and today's price in USD. Nothing is
 * preselected, not even a single candidate: the person says which coin it is.
 */
export function CoinCandidateList({
  candidates,
  selected,
  onSelect,
  locale,
  label,
  unranked,
}: CoinCandidateListProps): React.JSX.Element {
  return (
    <RadioGroup
      aria-label={label}
      value={selected ?? ''}
      onChange={event => onSelect(event.target.value)}
      sx={{ gap: 0.5 }}
    >
      {candidates.map(coin => (
        <FormControlLabel
          key={coin.id}
          value={coin.id}
          control={<Radio size="small" />}
          disableTypography
          sx={{
            m: 0,
            px: 1,
            py: 0.75,
            borderRadius: '10px',
            border: '1px solid',
            borderColor: selected === coin.id ? 'var(--primary)' : 'var(--border)',
            bgcolor: selected === coin.id ? 'var(--primary-50)' : 'transparent',
            '&:hover': { bgcolor: 'var(--surface-soft)' },
          }}
          label={
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, width: '100%', ml: 0.5 }}>
              <TokenIcon asset={coin.symbol} coinId={coin.id} size={28} />
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography variant="body2" sx={{ fontWeight: 500 }} noWrap>
                  {coin.name}
                </Typography>
                <Typography variant="body2" sx={{ fontSize: 13, color: 'var(--text-muted)' }}>
                  {coin.symbol} ·{' '}
                  {coin.marketCapRank === null ? unranked : `#${coin.marketCapRank}`}
                </Typography>
              </Box>
              <Typography
                variant="body2"
                sx={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', fontWeight: 500 }}
              >
                {formatCoinPrice(coin.symbol, coin.usdPrice, 'USD', locale)}
              </Typography>
            </Box>
          }
        />
      ))}
    </RadioGroup>
  );
}
