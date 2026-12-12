'use client';

import { Alert, Box, Typography } from '@mui/material';
import type React from 'react';
import { earliestDay, SetRateLink } from '@/app/(main)/dashboard/components/MissingRatesBanner';
import { useIntlayer } from '@/app/i18n';
import type { DatevPreview } from '@/app/lib/contracts';
import { useCategoryName } from '@/app/lib/use-category-name';
import { fill } from './datev-chart';

/** What the file would hold, and what keeps it from being made. */
export function DatevPreviewSummary({
  preview,
  numbersMissing,
}: {
  preview: DatevPreview;
  numbersMissing: boolean;
}): React.ReactElement {
  const t = useIntlayer('datevExport');
  const taxYear = useIntlayer('taxYearView');
  const categoryName = useCategoryName();

  return (
    <Box sx={{ mt: 1.5 }} data-testid="datev-preview">
      <Typography sx={{ fontSize: 13 }}>
        {fill(t.bookings.value, { count: preview.bookings })}
      </Typography>
      {preview.converted > 0 ? (
        <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>
          {fill(t.converted.value, { count: preview.converted })}
        </Typography>
      ) : null}
      {numbersMissing ? (
        <Alert severity="info" sx={{ mt: 1 }}>
          {t.numbersMissing.value}
        </Alert>
      ) : null}
      {preview.skipped.unmapped.length > 0 ? (
        <Alert severity="warning" sx={{ mt: 1 }}>
          {fill(t.unmapped.value, {
            categories: preview.skipped.unmapped
              .map(item => `${categoryName(item.name)} (${item.count})`)
              .join(', '),
          })}
        </Alert>
      ) : null}
      {preview.skipped.foreignCurrencies.length > 0 ? (
        <Alert severity="error" sx={{ mt: 1 }}>
          {fill(taxYear.missingRates.value, {
            currencies: preview.skipped.foreignCurrencies.join(', '),
          })}{' '}
          <SetRateLink day={earliestDay(preview.skipped.missing)} gaps={preview.skipped.missing} />
        </Alert>
      ) : null}
      {preview.skipped.foreignCurrency + preview.skipped.uncategorized > 0 ? (
        <Alert severity="warning" sx={{ mt: 1 }}>
          {fill(t.leftOut.value, {
            foreign: preview.skipped.foreignCurrency,
            uncategorized: preview.skipped.uncategorized,
          })}
        </Alert>
      ) : null}
      {preview.issues.length > 0 ? (
        <Alert severity="warning" sx={{ mt: 1 }}>
          {fill(t.issues.value, { count: preview.issues.length })}
        </Alert>
      ) : null}
    </Box>
  );
}
