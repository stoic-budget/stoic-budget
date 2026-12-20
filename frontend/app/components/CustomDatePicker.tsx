'use client';

import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import { format, isValid, parseISO } from 'date-fns';
import type React from 'react';
import { useState } from 'react';
import { FORM_CONTROL_SX } from '@/app/components/ui/input';
import { resolvePickerFormat } from '@/app/lib/user-format';
import { useUserFormat } from '@/app/lib/user-format-store';

interface CustomDatePickerProps {
  value?: string | null;
  onChange: (date: string) => void;
  label?: React.ReactNode;
  placeholder?: string;
  helperText?: string;
  containerTestId?: string;
  /** Id of the text input, for an external `<label htmlFor>`. */
  id?: string;
  /** Match the tall form-control sizing used by Input/Select. */
  large?: boolean;
  /** Field size when not `large`; defaults to small. */
  size?: 'small' | 'medium';
  error?: boolean;
  /** Earliest and latest selectable days, as `yyyy-MM-dd`. */
  minDate?: string;
  maxDate?: string;
  /** A filter-sized field: "Sep 1, 2024" and a small calendar icon. */
  compact?: boolean;
  /** A button that empties the field, for a date that may be left out. */
  clearable?: boolean;
  /** Shown, not changed: a field that looks editable but saves nothing misleads. */
  disabled?: boolean;
}

const DATE_VALUE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const normalizeToDate = (value?: string | null): Date | null => {
  if (!value) {
    return null;
  }

  if (DATE_VALUE_REGEX.test(value)) {
    const d = parseISO(value);
    return isValid(d) ? d : null;
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return parsed;
};

export default function CustomDatePicker({
  value,
  onChange,
  label,
  placeholder,
  helperText,
  containerTestId,
  id,
  large,
  size = 'small',
  error,
  minDate,
  maxDate,
  compact,
  clearable,
  disabled,
}: CustomDatePickerProps) {
  const dateValue = normalizeToDate(value);
  const { preferences } = useUserFormat();
  const displayFormat = resolvePickerFormat(preferences);
  // Where empty removes a date, a half-erased one must not count as empty. MUI reports both as
  // null, so a clearable field holds what is on screen and calls onChange('') only for its clear
  // button, or when focus leaves it with every part erased.
  const [draft, setDraft] = useState(dateValue);
  const [drafted, setDrafted] = useState(value);
  if (value !== drafted) {
    setDrafted(value);
    setDraft(dateValue);
  }

  const handleChange = (date: Date | null) => {
    setDraft(date);
    if (date && isValid(date)) {
      onChange(format(date, 'yyyy-MM-dd'));
    } else if (!clearable) {
      onChange('');
    }
  };

  const handleBlur = (event: React.FocusEvent<HTMLDivElement>) => {
    const left = !event.currentTarget.contains(event.relatedTarget);
    // The hidden input holds the whole text; it is '' only when no part is filled.
    if (clearable && value && left && event.currentTarget.querySelector('input')?.value === '') {
      onChange('');
    }
  };

  return (
    <div data-testid={containerTestId} role="group" onBlur={handleBlur}>
      <DatePicker
        label={label}
        value={clearable ? draft : dateValue}
        onChange={handleChange}
        disabled={disabled}
        format={compact ? 'MMM d, yyyy' : displayFormat}
        minDate={normalizeToDate(minDate) ?? undefined}
        maxDate={normalizeToDate(maxDate) ?? undefined}
        slotProps={{
          field: { clearable, onClear: () => onChange('') },
          ...(compact ? { openPickerIcon: { fontSize: 'small' } } : {}),
          textField: {
            fullWidth: true,
            id,
            size: large ? 'medium' : size,
            error,
            sx: large ? { '& .MuiPickersInputBase-root': FORM_CONTROL_SX } : undefined,
            helperText: helperText,
            placeholder: placeholder,
          } as any,
        }}
      />
    </div>
  );
}
