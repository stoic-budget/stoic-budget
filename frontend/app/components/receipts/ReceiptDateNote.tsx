'use client';

import { Alert, Button } from '@mui/material';
import { formatDate } from '@/app/components/transactions/helpers/transactionFormatters';
import { useIntlayer, useLocale } from '@/app/i18n';
import { dateOrderNoteOf, fillNote } from '@/app/lib/receipt-date-note';

/**
 * A receipt date whose day and month could be either way round, said with both
 * readings in words, and one click to take the other. Gone once the date in
 * the form is no longer the one read.
 */
export function ReceiptDateNote({
  issues,
  date,
  onUseDate,
}: {
  issues: readonly string[] | undefined;
  date: string;
  onUseDate: (date: string) => void;
}) {
  const t = useIntlayer('receiptDateNote');
  const { locale } = useLocale();
  const note = dateOrderNoteOf(issues);
  if (!note || note.read !== date) {
    return null;
  }
  const values = { read: formatDate(note.read, locale), other: formatDate(note.other, locale) };
  return (
    <Alert
      severity="warning"
      data-testid="receipt-date-note"
      sx={{ mt: 2 }}
      action={
        <Button color="inherit" size="small" onClick={() => onUseDate(note.other)}>
          {fillNote(t.useOther.value, values)}
        </Button>
      }
    >
      {fillNote(t.readBothWays.value, values)}
    </Alert>
  );
}
