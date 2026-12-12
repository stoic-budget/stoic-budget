'use client';

import TextField, { type TextFieldProps } from '@mui/material/TextField';
import { useCurrencyField } from './useCurrencyField';

type CurrencyTextFieldProps = Pick<
  TextFieldProps,
  'label' | 'disabled' | 'error' | 'helperText' | 'sx'
> & {
  value: string;
  onChange: (code: string) => void;
  noneLabel?: string;
};

/** `useCurrencyField` as a small MUI text field. */
export function CurrencyTextField({
  value,
  onChange,
  noneLabel,
  disabled,
  ...props
}: CurrencyTextFieldProps): React.JSX.Element {
  const field = useCurrencyField({ value, onChange, disabled, noneLabel });
  return (
    <>
      <TextField
        {...props}
        size="small"
        disabled={disabled}
        value={field.display}
        // Always up: a label resting inside an empty field moves under the pointer
        // on mousedown and the click never reaches the input.
        slotProps={{ htmlInput: field.inputProps, inputLabel: { shrink: true } }}
      />
      {field.drawer}
    </>
  );
}
