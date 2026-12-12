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
        slotProps={{ htmlInput: field.inputProps }}
      />
      {field.drawer}
    </>
  );
}
