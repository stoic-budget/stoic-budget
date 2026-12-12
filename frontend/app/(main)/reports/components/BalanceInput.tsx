'use client';

import Box from '@mui/material/Box';
import type React from 'react';

interface BalanceInputProps {
  label: string;
  /** What the field holds now; undefined until the sheet's values are in. */
  value: string | undefined;
  /** What it held when the sheet loaded. */
  loaded: string | undefined;
  /** Named beside the field when the value stays in its own currency, for want of a rate. */
  currency?: string;
  disabled: boolean;
  onChange: (value: string) => void;
  onCommit: () => void;
}

/** One typed line of the balance sheet. An untouched zero is left blank, behind the dash. */
export function BalanceInput({
  label,
  value,
  loaded,
  currency,
  disabled,
  onChange,
  onCommit,
}: BalanceInputProps): React.JSX.Element {
  const shown = value ?? '';
  return (
    <>
      <input
        type="number"
        step="0.01"
        placeholder="—"
        style={{
          width: 112,
          border: 'none',
          borderRadius: 0,
          background: 'transparent',
          padding: '4px 0',
          textAlign: 'right',
          fontFamily: 'inherit',
          fontVariantNumeric: 'tabular-nums',
          fontSize: 14,
          color: 'var(--foreground)',
        }}
        value={shown === loaded && Number(shown) === 0 ? '' : shown}
        onChange={event => onChange(event.target.value)}
        onBlur={onCommit}
        onKeyDown={event => {
          if (event.key === 'Enter') {
            event.currentTarget.blur();
          }
        }}
        disabled={disabled}
        aria-label={currency ? `${label} (${currency})` : label}
      />
      {currency && (
        <Box component="span" sx={{ fontSize: 12, color: 'var(--text-muted)' }}>
          {currency}
        </Box>
      )}
    </>
  );
}
