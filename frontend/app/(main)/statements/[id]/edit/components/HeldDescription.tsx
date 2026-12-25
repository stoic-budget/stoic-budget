'use client';

import Typography from '@mui/material/Typography';
import { useLocale } from '@/app/i18n';
import { type PluralForms, plural } from '@/app/lib/plural';

/** The flags that decide whether a row counts in the figures (as the backend's `onlyCounted`). */
export type RowFlags = { isVerified?: boolean; isDuplicate?: boolean; isPending?: boolean };

/** The banner's sentences when rows count already: some of them, or all. */
export type HeldLabels = { some: PluralForms; all: PluralForms };

/** Reads them from the page's `balanceReview…` strings. */
export const heldLabels = (text: (key: string) => string): HeldLabels => ({
  some: { one: text('CountedOne'), few: text('CountedFew'), many: text('CountedMany') },
  all: { one: text('CountedAllOne'), few: text('CountedAllFew'), many: text('CountedAllMany') },
});

/** Rows that can count: not a duplicate, not still pending at the bank. */
const countable = (rows: readonly RowFlags[]) =>
  rows.filter(row => !(row.isDuplicate || row.isPending));

/** Rows that count already: confirmed, not a duplicate, not still pending at the bank. */
export const countedRows = (rows: readonly RowFlags[]): number =>
  countable(rows).filter(row => row.isVerified === true).length;

/**
 * What a held statement's banner says about its figures. Its rows stay out while unconfirmed,
 * and none can be confirmed until the discrepancy is (#1770); rows confirmed before that still
 * count, so the banner names how many instead of saying the whole statement stays out,
 * and says so plainly when that is every row (`counted.all`).
 */
export function HeldDescription({
  rows,
  description,
  counted,
}: {
  rows: readonly RowFlags[];
  description: string;
  counted: HeldLabels;
}): React.ReactElement {
  const { locale } = useLocale();
  const count = countedRows(rows);
  const forms = count === countable(rows).length ? counted.all : counted.some;
  return (
    <Typography variant="body2">
      {count > 0 ? plural(locale, count, forms) : description}
    </Typography>
  );
}
