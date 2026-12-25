'use client';

import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { MissingRatesBanner } from '@/app/(main)/dashboard/components/MissingRatesBanner';
import { PrivateAmount } from '@/app/components/ui/private-amount';
import { useIntlayer, useLocale } from '@/app/i18n';
import { moneyOrDash } from '@/app/lib/format-money';
import { formatStoredDateWithOptions } from '@/app/lib/user-format-store';
import type { AgeingBucket, ReconciliationData } from '../useReconciliation';

export const BUCKETS: Array<{ key: AgeingBucket; label: string }> = [
  { key: 'current', label: 'bucketCurrent' },
  { key: 'd1_30', label: 'bucket1' },
  { key: 'd31_60', label: 'bucket2' },
  { key: 'd61_90', label: 'bucket3' },
  { key: 'd90_plus', label: 'bucket4' },
];

/**
 * Open bills by how long past due, in `currency`; a bucket with a bill in a currency with no rate
 * is a dash. Under the table, each currency converted into it with the rate and the day of that
 * rate, which may be older than today ("In EUR; converted: GBP at 1.25 (28 Jun 2026)").
 */
export function AgeingTable({
  ageing,
  money,
  currency,
  convertedRates = [],
  missingRates,
  missing,
}: {
  ageing: ReconciliationData['ageing'];
  money: (value: number) => string;
  currency: string;
  convertedRates?: ReconciliationData['convertedRates'];
  missingRates?: ReconciliationData['missingRates'];
  missing?: ReconciliationData['missing'];
}) {
  const t = useIntlayer('reconcilePage');
  const { locale } = useLocale();
  const rates = convertedRates
    .map(entry =>
      t.ageingRate.value
        .replace('{{code}}', entry.currency)
        // Significant digits, so a tiny rate is not shown as a flat 0.
        .replace('{{rate}}', entry.rate.toLocaleString(locale, { maximumSignificantDigits: 6 }))
        .replace(
          '{{date}}',
          formatStoredDateWithOptions(entry.rateDate, {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
          }),
        ),
    )
    .join(', ');
  return (
    <Box role="group" aria-label={t.ageing.value} tabIndex={0} sx={{ overflowX: 'auto' }}>
      <Box
        component="table"
        sx={{
          width: '100%',
          borderCollapse: 'collapse',
          '& th, & td': { pr: 1.5, whiteSpace: 'nowrap' },
          '& th': { textAlign: 'left', py: 0.5, color: 'text.secondary', fontSize: 12 },
          '& td': { py: 0.75, borderTop: 1, borderColor: 'divider', fontSize: 14 },
        }}
      >
        <thead>
          <tr>
            <th />
            {BUCKETS.map(bucket => (
              <th key={bucket.key}>{t[bucket.label as 'bucketCurrent']}</th>
            ))}
            <th>{t.total}</th>
          </tr>
        </thead>
        <tbody>
          {ageing.map(row => (
            <tr key={row.direction}>
              <td>{row.direction === 'receivable' ? t.receivables : t.payables}</td>
              {BUCKETS.map(bucket => (
                <td key={bucket.key}>
                  <PrivateAmount>{moneyOrDash(row.buckets[bucket.key], money)}</PrivateAmount>
                </td>
              ))}
              <td>
                <strong>
                  <PrivateAmount>{moneyOrDash(row.total, money)}</PrivateAmount>
                </strong>
              </td>
            </tr>
          ))}
        </tbody>
      </Box>
      {rates && (
        <Typography variant="caption" sx={{ display: 'block', mt: 1, color: 'text.secondary' }}>
          {t.ageingConverted.value.replace('{{currency}}', currency).replace('{{rates}}', rates)}
        </Typography>
      )}
      <MissingRatesBanner notCounted={missingRates} missing={missing} />
    </Box>
  );
}
