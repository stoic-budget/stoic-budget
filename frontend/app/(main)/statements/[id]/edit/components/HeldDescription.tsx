'use client';

import Typography from '@mui/material/Typography';
import { useLocale } from '@/app/i18n';
import { type PluralForms, plural } from '@/app/lib/plural';

/** The flags that decide whether a row counts in the figures (as the backend's `onlyCounted`). */
export type RowFlags = { isVerified?: boolean; isDuplicate?: boolean; isPending?: boolean };

/** Rows that count already: confirmed, not a duplicate, not still pending at the bank. */
export const countedRows = (rows: readonly RowFlags[]): number =>
  rows.filter(row => row.isVerified === true && !row.isDuplicate && !row.isPending).length;

/**
 * What a held statement's banner says about its figures. Its rows stay out while unconfirmed,
 * and none can be confirmed until the discrepancy is (#1770); rows confirmed before that still
 * count, so the banner names how many instead of saying the whole statement stays out.
 */
export function HeldDescription({
  rows,
  description,
  counted,
}: {
  rows: readonly RowFlags[];
  description: string;
  counted: PluralForms;
}): React.ReactElement {
  const { locale } = useLocale();
  const count = countedRows(rows);
  return (
    <Typography variant="body2">
      {count > 0 ? plural(locale, count, counted) : description}
    </Typography>
  );
}
