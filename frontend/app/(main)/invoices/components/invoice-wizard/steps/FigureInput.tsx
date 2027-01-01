'use client';

import type React from 'react';
import { useState } from 'react';
import { Input, type InputProps } from '@/app/components/ui/input';

type FigureInputProps = Omit<InputProps, 'value' | 'onChange' | 'type'> & {
  value: number;
  onValue: (value: number) => void;
};

/**
 * A line's quantity or unit price. What was typed stays while it means the value:
 * "90.0" on the way to "90.05" reads as 90, and showing 90 instead would drop the
 * point, so the next digit made it 905. A zero in front of a digit goes, so "100"
 * typed after the starting 0 reads 100, not 0100.
 */
export function FigureInput({ value, onValue, ...props }: FigureInputProps): React.ReactElement {
  const [typed, setTyped] = useState('');
  const shown = typed !== '' && Number(typed) === value ? typed : String(value);
  return (
    <Input
      {...props}
      type="number"
      value={shown}
      onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
        setTyped(event.target.value.replace(/^0+(?=\d)/, ''));
        onValue(Number(event.target.value));
      }}
    />
  );
}
