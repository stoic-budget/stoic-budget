'use client';

import {
  Alert,
  Button,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
} from '@mui/material';
import type React from 'react';
import { useState } from 'react';
import {
  gapName,
  gapNames,
  SetRateLink,
} from '@/app/(main)/dashboard/components/MissingRatesBanner';
import { PRIVATE_CLASS } from '@/app/components/ui/private-amount';
import { useIntlayer } from '@/app/i18n';
import type { TaxReturnPreview, TaxReturnRecord } from '@/app/lib/contracts';
import { formatMoney, toDateInput } from './tax-return.helpers';

/**
 * What an unfiled return leaves out: rows with no exchange rate for their day
 * (it cannot be filed with them), rows still waiting in Review (it can, but
 * their VAT is not in it until they are approved), rows with no category,
 * for which no tax is worked out at all, and invoice payments in another
 * currency still on the category's VAT instead of the invoice's (#1127).
 */
export function ReturnWarnings({
  totals,
}: {
  totals:
    | Pick<
        TaxReturnPreview,
        'missingRates' | 'awaitingReview' | 'uncategorized' | 'invoiceVatPending'
      >
    | null
    | undefined;
}): React.ReactElement | null {
  const t = useIntlayer('taxReturnView');
  if (!totals) return null;
  const currencies = gapNames([], totals.missingRates).join(', ');
  const rows = new Set(totals.missingRates.map(row => row.transactionId)).size;
  return (
    <>
      {totals.missingRates.length > 0 ? (
        <Alert severity="warning">
          {t.missingRates.value
            .replace('{count}', String(rows))
            .replace('{currencies}', currencies)}{' '}
          <SetRateLink
            day={totals.missingRates.map(row => row.date).sort()[0]}
            gaps={totals.missingRates}
          />
        </Alert>
      ) : null}
      {totals.awaitingReview > 0 ? (
        <Alert severity="warning">
          {t.awaitingReview.value.replace('{count}', String(totals.awaitingReview))}
        </Alert>
      ) : null}
      {totals.invoiceVatPending > 0 ? (
        <Alert severity="warning">
          {t.invoiceVatPending.value.replace('{count}', String(totals.invoiceVatPending))}
        </Alert>
      ) : null}
      {totals.uncategorized > 0 ? (
        <Alert severity="warning">
          {t.uncategorized.value.replace('{count}', String(totals.uncategorized))}
        </Alert>
      ) : null}
    </>
  );
}

/**
 * Whether to file: at once when nothing waits in Review, otherwise once the
 * person agrees that those rows stay out of the return for good.
 */
export function mayFile(
  totals: Pick<TaxReturnPreview, 'awaitingReview'> | null | undefined,
  question: { value: string },
): boolean {
  const waiting = totals?.awaitingReview ?? 0;
  return waiting === 0 || window.confirm(question.value.replace('{count}', String(waiting)));
}

/**
 * A filed period: what was submitted, and the rows the period's return counts
 * today but the filed one does not hold (#669): confirmed, moved in or taxed
 * after filing, or left out for want of an exchange rate, each with its own
 * sentence. They are in neither this return nor the next one, which
 * selects by date, so they are listed with the way to report them: a
 * corrected return, by reopening the period and filing it again.
 */
export function FiledNotice({
  record,
}: {
  record: Pick<TaxReturnRecord, 'notInFiledReturn'>;
}): React.ReactElement {
  const t = useIntlayer('taxReturnView');
  const [open, setOpen] = useState(false);
  const late = record.notInFiledReturn ?? [];
  const count = (reason: string) => late.filter(row => row.reason === reason).length;
  // One sentence per reason the filed return lacks rows for.
  const notices = [
    { count: count('confirmed_late'), text: t.confirmedLate.value },
    { count: count('changed_late'), text: t.changedLate.value },
    { count: count('no_rate'), text: t.leftOutNoRate.value },
  ].filter(notice => notice.count > 0);
  return (
    <>
      <Alert severity="info">{t.filedNotice}</Alert>
      {late.length > 0 ? (
        <Alert
          severity="warning"
          action={
            <Button size="small" onClick={() => setOpen(!open)} sx={{ textTransform: 'none' }}>
              {open ? t.hideConfirmedAfterFiling : t.showConfirmedAfterFiling}
            </Button>
          }
        >
          <Stack spacing={1}>
            {notices.map(notice => (
              <span key={notice.text}>{notice.text.replace('{count}', String(notice.count))}</span>
            ))}
            {open ? (
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>{t.colDate}</TableCell>
                    <TableCell>{t.colCounterparty}</TableCell>
                    <TableCell align="right">{t.colTax}</TableCell>
                    <TableCell>{t.colConfirmedAt}</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {late.map(row => (
                    <TableRow key={row.transactionId}>
                      <TableCell>{row.date}</TableCell>
                      <TableCell>{row.counterparty}</TableCell>
                      <TableCell align="right" className={PRIVATE_CLASS}>
                        {row.taxAmount === null ? '—' : formatMoney(row.taxAmount, row.currency)}
                      </TableCell>
                      <TableCell>
                        {/* The reader's own calendar day, as the period pickers use. */}
                        {row.reason === 'no_rate'
                          ? row.taxAmount === null
                            ? `${t.reasonNoRate.value} (${gapName(row)})`
                            : t.reasonNoRate
                          : row.confirmedAt
                            ? toDateInput(new Date(row.confirmedAt))
                            : '—'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : null}
          </Stack>
        </Alert>
      ) : null}
    </>
  );
}
