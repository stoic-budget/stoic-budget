'use client';

import { ChevronDown } from '@/app/components/icons';
import { tokens } from '@/lib/theme-tokens';

/** The manual form's currency row: the code, and a tap opens the picker. */
export function ExpenseCurrencyButton({
  currency,
  onClick,
}: {
  currency: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        marginTop: 48,
        display: 'inline-flex',
        height: 64,
        width: '100%',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        borderRadius: tokens.radius.md,
        border: '1px solid var(--border-color, var(--border-color))',
        background: 'var(--muted)',
        padding: '0 24px',
        fontSize: 18,
        fontWeight: 500,
        color: 'var(--foreground)',
        cursor: 'pointer',
      }}
    >
      {currency}
      <ChevronDown size={20} style={{ color: 'var(--muted-foreground)' }} />
    </button>
  );
}
