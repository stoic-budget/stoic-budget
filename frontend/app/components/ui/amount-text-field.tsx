'use client';

import TextField, { type TextFieldProps } from '@mui/material/TextField';
import { useState } from 'react';
import { useIntlayer } from '@/app/i18n';
import { moneyText, readTypedMoney } from '@/app/lib/typed-money';

/**
 * An amount typed into a form: "150,50" and "150.50" are both 150.50, and a lone
 * group of three is thousands ("1,500"), as the number fields these replace read it.
 * Null for text that cannot be read one way only.
 */
export function readFormAmount(
  text: string,
  currency?: string | null,
  signed = false,
): number | null {
  return readTypedMoney(text, currency, { grouped: true, signed });
}

type FieldProps = Omit<TextFieldProps, 'type' | 'value' | 'onChange' | 'error' | 'slotProps'> & {
  currency?: string | null;
  /** A leading minus is allowed (a withdrawal). */
  signed?: boolean;
};

/**
 * A text field for an amount. Not `type="number"`: the browser drops a decimal
 * comma there, so "150,50" became 15050 (#1816). Text it cannot read is marked
 * and says what to type.
 */
export function AmountTextField({
  value,
  onChange,
  currency,
  signed = false,
  helperText,
  ...props
}: FieldProps & { value: string; onChange: (text: string) => void }): React.JSX.Element {
  const t = useIntlayer('accountBalanceCheck');
  const unreadable = value.trim() !== '' && readFormAmount(value, currency, signed) === null;
  return (
    <TextField
      {...props}
      value={value}
      onChange={event => onChange(event.target.value)}
      error={unreadable}
      helperText={unreadable ? t.invalidAmount.value : helperText}
      slotProps={{ htmlInput: { inputMode: 'decimal' } }}
    />
  );
}

const textOf = (value: number, currency?: string | null) =>
  value ? moneyText(value, currency) : '';

/**
 * `AmountTextField` for a form that keeps the amount as a number: the typed text
 * stays while it still reads as that number, so "150," is not cut back to "150".
 * Unreadable text reports 0.
 */
export function NumberAmountField({
  value,
  onChange,
  currency,
  ...props
}: FieldProps & { value: number; onChange: (value: number) => void }): React.JSX.Element {
  const [text, setText] = useState(() => textOf(value, currency));
  // A value set from outside (a suggestion, another goal opened) replaces the text.
  if ((readFormAmount(text, currency) ?? 0) !== (value || 0)) {
    setText(textOf(value, currency));
  }
  return (
    <AmountTextField
      {...props}
      currency={currency}
      value={text}
      onChange={next => {
        setText(next);
        onChange(readFormAmount(next, currency) ?? 0);
      }}
    />
  );
}
