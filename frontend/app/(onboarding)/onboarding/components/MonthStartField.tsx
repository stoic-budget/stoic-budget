'use client';

import Box from '@mui/material/Box';
import { useState } from 'react';
import { Select } from '@/app/components/ui/select';
import { FORM_CONTROL_SX } from '@/app/components/ui/input';
import { useIntlayer } from '@/app/i18n';
import type { MonthStartSetting } from '@/app/lib/contracts';
import { FieldLabel, OnboardingTextField } from './OnboardingField';

type Mode = 'first' | 'payday' | 'last_business_day';

const DEFAULT_PAYDAY = '28';
const FIRST: MonthStartSetting = { kind: 'day', day: 1 };
const DAY = /^(?:[1-9]|[12]\d|3[01])$/;

const modeOf = (value: MonthStartSetting | undefined): Mode => {
  if (value?.kind === 'last_business_day') return 'last_business_day';
  return value?.kind === 'day' && value.day !== 1 ? 'payday' : 'first';
};

/**
 * "When does your month start?", phrased as paydays. It writes the same rule as
 * Settings › Profile › Start of the month; an invalid day falls back to the 1st.
 */
export function MonthStartField({
  value,
  onChange,
}: {
  value: MonthStartSetting | undefined;
  onChange: (value: MonthStartSetting) => void;
}) {
  const t = useIntlayer('onboardingMonthStart');
  const [mode, setMode] = useState<Mode>(modeOf(value));
  const [day, setDay] = useState(value?.kind === 'day' && value.day !== 1 ? String(value.day) : '');

  const pick = (next: Mode) => {
    setMode(next);
    if (next === 'payday') {
      setDay(DEFAULT_PAYDAY);
      onChange({ kind: 'day', day: Number(DEFAULT_PAYDAY) });
    } else {
      onChange(next === 'first' ? FIRST : { kind: 'last_business_day' });
    }
  };
  const typeDay = (text: string) => {
    setDay(text);
    onChange(DAY.test(text.trim()) ? { kind: 'day', day: Number(text.trim()) } : FIRST);
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      <FieldLabel id="month-start-label">{t.label.value}</FieldLabel>
      <Select
        fullWidth
        id="month-start"
        labelId="month-start-label"
        value={mode}
        onChange={next => pick(next as Mode)}
        options={[
          { value: 'first', label: t.first.value },
          { value: 'payday', label: t.payday.value },
          { value: 'last_business_day', label: t.lastBusinessDay.value },
        ]}
        sx={FORM_CONTROL_SX}
      />
      {mode === 'payday' ? (
        <OnboardingTextField
          id="month-start-day"
          label={t.dayLabel.value}
          value={day}
          onChange={typeDay}
        />
      ) : null}
      {mode === 'payday' && !DAY.test(day.trim()) ? (
        <Box component="p" role="alert" sx={{ m: 0, fontSize: 13, color: 'var(--destructive)' }}>
          {t.dayInvalid.value}
        </Box>
      ) : (
        <Box component="p" sx={{ m: 0, fontSize: 13, color: 'var(--muted-foreground)' }}>
          {t.hint.value}
        </Box>
      )}
    </Box>
  );
}
