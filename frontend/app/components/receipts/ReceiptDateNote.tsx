'use client';

import { Alert, Button, Stack } from '@mui/material';
import { useIntlayer, useLocale } from '@/app/i18n';
import { dateOrderNoteOf, fillNote, formatNoteDate } from '@/app/lib/receipt-date-note';

/**
 * A receipt date whose day and month could be either way round, said with both
 * readings in words, one click to take the other and one to say the date read
 * is right. Gone once the date in the form is no longer the one read, or
 * someone confirmed it.
 */
export function ReceiptDateNote({
  issues,
  date,
  confirmed,
  onUseDate,
  onConfirm,
}: {
  issues: readonly string[] | undefined;
  date: string;
  confirmed?: string | null;
  onUseDate: (date: string) => void;
  onConfirm: (date: string) => void;
}) {
  const t = useIntlayer('receiptDateNote');
  const { locale } = useLocale();
  const note = dateOrderNoteOf(issues);
  if (!note || note.read !== date || note.read === confirmed) {
    return null;
  }
  const values = {
    read: formatNoteDate(note.read, locale),
    other: formatNoteDate(note.other, locale),
  };
  return (
    <Alert
      severity="warning"
      data-testid="receipt-date-note"
      sx={{ mt: 2 }}
      action={
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={0.5}>
          <Button color="inherit" size="small" onClick={() => onConfirm(note.read)}>
            {t.dateIsRight.value}
          </Button>
          <Button color="inherit" size="small" onClick={() => onUseDate(note.other)}>
            {fillNote(t.useOther.value, values)}
          </Button>
        </Stack>
      }
    >
      {fillNote(t.readBothWays.value, values)}
    </Alert>
  );
}
