import type React from 'react';
import { sanitizeManualAmountInput } from '@/app/lib/statement-expense-drawer';

/** The amount step's big figure: currency and number centred together, the whole row a tap target. */
export function ExpenseAmountRow({
  inputRef,
  symbol,
  fontSize,
  value,
  onChange,
}: {
  inputRef: React.Ref<HTMLInputElement>;
  symbol: string;
  fontSize: number | string;
  value: string;
  onChange: (value: string) => void;
}): React.JSX.Element {
  const figure = { lineHeight: 1, fontWeight: 500, color: 'var(--foreground)', fontSize };
  return (
    <label
      htmlFor="expense-manual-amount"
      style={{
        display: 'flex',
        height: 96,
        width: '100%',
        alignItems: 'flex-end',
        justifyContent: 'center',
        gap: 8,
      }}
    >
      <span style={{ ...figure, flexShrink: 0 }}>{symbol}</span>
      <input
        ref={inputRef}
        // biome-ignore lint/a11y/noAutofocus: amount is the step's sole input; drawer opens for typing
        autoFocus
        id="expense-manual-amount"
        // Without it the name would be the wrapping label's content, symbol and all.
        aria-labelledby="expense-amount-label"
        inputMode="decimal"
        value={value}
        onChange={event => onChange(sanitizeManualAmountInput(event.target.value))}
        placeholder="0"
        style={{
          ...figure,
          minWidth: 0,
          width: `${value.length || 1}.2ch`,
          maxWidth: '100%',
          border: 0,
          outline: 'none',
          background: 'transparent',
          padding: 0,
          fontFamily: 'inherit',
        }}
      />
    </label>
  );
}
