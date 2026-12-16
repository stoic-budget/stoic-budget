'use client';

import FormControlLabel from '@mui/material/FormControlLabel';
import Switch from '@mui/material/Switch';
import { useIntlayer } from '@/app/i18n';

/** On its own, not a Type: it goes together with any type, date or other filter. */
export function SubscriptionFilterSwitch({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}): React.JSX.Element {
  const text = useIntlayer('statementSubscriptionFilter');
  return (
    <FormControlLabel
      labelPlacement="start"
      control={<Switch checked={checked} onChange={event => onChange(event.target.checked)} />}
      label={text.label.value}
      sx={{
        mx: 0,
        pl: 2,
        py: 1,
        justifyContent: 'space-between',
        '& .MuiFormControlLabel-label': {
          fontSize: 14,
          fontWeight: 500,
          color: 'var(--muted-foreground)',
        },
      }}
    />
  );
}
