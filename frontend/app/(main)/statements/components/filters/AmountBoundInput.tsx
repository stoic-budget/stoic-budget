'use client';

import { useState } from 'react';
import { amountOf } from '../../transactions/transaction-filters';

/**
 * One bound of an amount range. The typed text stays as typed ("12.", "12,5",
 * "1,000"): rebuilding the field from the number would drop the decimal mark.
 */
export function AmountBoundInput({
  value,
  onChange,
  style,
}: {
  value: number | null;
  onChange: (value: number | null) => void;
  style: React.CSSProperties;
}) {
  const [typed, setTyped] = useState('');
  // A bound changed from outside (reset, a saved view) wins over what was typed.
  const shown = (amountOf(typed) ?? null) === value ? typed : value === null ? '' : String(value);
  const unreadable = shown.trim() !== '' && amountOf(shown) === undefined;
  return (
    <input
      aria-invalid={unreadable}
      inputMode="decimal"
      value={shown}
      onChange={event => {
        setTyped(event.target.value);
        onChange(amountOf(event.target.value) ?? null);
      }}
      placeholder="0"
      style={unreadable ? { ...style, border: '1px solid var(--destructive)' } : style}
    />
  );
}
