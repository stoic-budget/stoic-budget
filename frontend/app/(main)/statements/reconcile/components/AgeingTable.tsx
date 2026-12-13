'use client';

import Box from '@mui/material/Box';
import { MissingRatesBanner } from '@/app/(main)/dashboard/components/MissingRatesBanner';
import { PrivateAmount } from '@/app/components/ui/private-amount';
import { useIntlayer } from '@/app/i18n';
import { moneyOrDash } from '@/app/lib/format-money';
import type { AgeingBucket, ReconciliationData } from '../useReconciliation';

export const BUCKETS: Array<{ key: AgeingBucket; label: string }> = [
  { key: 'current', label: 'bucketCurrent' },
  { key: 'd1_30', label: 'bucket1' },
  { key: 'd31_60', label: 'bucket2' },
  { key: 'd61_90', label: 'bucket3' },
  { key: 'd90_plus', label: 'bucket4' },
];

/** Open bills by how long past due; a bucket with a bill in a currency with no rate is a dash. */
export function AgeingTable({
  ageing,
  money,
  missingRates,
  missing,
}: {
  ageing: ReconciliationData['ageing'];
  money: (value: number) => string;
  missingRates?: ReconciliationData['missingRates'];
  missing?: ReconciliationData['missing'];
}) {
  const t = useIntlayer('reconcilePage');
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
      <MissingRatesBanner notCounted={missingRates} missing={missing} />
    </Box>
  );
}
