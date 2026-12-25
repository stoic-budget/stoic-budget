'use client';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Typography from '@mui/material/Typography';
import type React from 'react';
import { Breadcrumbs } from '@/app/components/ui/breadcrumbs';
import { LoadError } from '@/app/components/ui/load-error';
import { fillTemplateNodes, PrivateAmount } from '@/app/components/ui/private-amount';
import { useCurrencyDisplay } from '@/app/contexts/CurrencyDisplayContext';
import { useIntlayer, useLocale } from '@/app/i18n';
import { formatMoney } from '@/app/lib/format-money';
import { usePayeeName } from '@/app/lib/use-payee-name';
import { formatStoredDateWithOptions } from '@/app/lib/user-format-store';
import { tokens } from '@/lib/theme-tokens';
import { useReconciliation } from '../useReconciliation';
import { AgeingTable, BUCKETS } from './AgeingTable';
import { ReconcileSkeleton } from './ReconcileSkeleton';
import { REPORT_COLUMNS } from './report-columns';

const card = {
  border: '1px solid',
  borderColor: 'divider',
  borderRadius: tokens.radius.md,
  bgcolor: 'background.paper',
  p: 3,
} as const;

const fill = (template: string, values: Record<string, string>): string =>
  Object.entries(values).reduce(
    (text, [key, value]) => text.replaceAll(`{{${key}}}`, value),
    template,
  );

const formatDate = (date: string): string =>
  formatStoredDateWithOptions(date, { day: 'numeric', month: 'short' });

export function ReconcileView(): React.JSX.Element {
  const { workspaceCurrency } = useCurrencyDisplay();
  const t = useIntlayer('reconcilePage');
  const payeeName = usePayeeName();
  const { locale } = useLocale();
  const { data, isPending, isFetching, error, confirm, confirming } = useReconciliation();
  const money = (value: number, currency?: string) =>
    formatMoney(value, currency ?? data?.currency ?? workspaceCurrency, locale);

  return (
    // minmax(0, 1fr): grid items default to min-width: auto, and the ageing
    // table then pushed every card past the edge of a phone.
    <Box
      sx={{
        px: { xs: 2, md: 4 },
        py: 3,
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr)',
        // A short page must not stretch its rows apart.
        alignContent: 'start',
        gap: 3,
      }}
    >
      <Breadcrumbs parent="/statements/pay" current={t.title} />
      <Box>
        <Typography
          variant="h5"
          sx={{
            fontWeight: 500,
          }}
        >
          {t.title}
        </Typography>
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          {t.subtitle}
        </Typography>
      </Box>

      {isPending && <ReconcileSkeleton card={card} buckets={BUCKETS} />}
      {error && <LoadError spacing={2}>{t.error}</LoadError>}

      {data && (
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1fr)',
            gap: 3,
            opacity: isFetching ? 0.6 : 1,
            transition: 'opacity 150ms',
          }}
        >
          <Box sx={card}>
            <Typography
              variant="subtitle1"
              sx={{
                fontWeight: 500,
                mb: 1.5,
              }}
            >
              {t.matches}
            </Typography>
            {data.matches.length === 0 ? (
              <Typography
                variant="body2"
                sx={{
                  color: 'text.secondary',
                }}
              >
                {t.noMatches}
              </Typography>
            ) : (
              <Box sx={{ display: 'grid', gap: 1 }}>
                {data.matches.map(match => (
                  <Box
                    key={`${match.itemId}:${match.transactionId}`}
                    data-testid={`match-${match.itemId}`}
                    sx={{
                      display: 'grid',
                      gridTemplateColumns: {
                        xs: 'minmax(0, 1fr)',
                        md: 'minmax(0, 1fr) minmax(0, 1fr) auto',
                      },
                      gap: 1.5,
                      alignItems: 'center',
                      py: 1,
                      borderTop: 1,
                      borderColor: 'divider',
                    }}
                  >
                    <Box>
                      <Typography
                        variant="body2"
                        sx={{
                          fontWeight: 500,
                        }}
                      >
                        {match.item.vendor}
                      </Typography>
                      <Typography
                        variant="caption"
                        sx={{
                          color: 'text.secondary',
                        }}
                      >
                        {match.item.direction === 'receivable' ? t.receivables : t.payables} ·{' '}
                        <PrivateAmount>
                          {money(match.item.amount, match.item.currency)}
                        </PrivateAmount>{' '}
                        ·{' '}
                        {match.item.dueDate
                          ? fill(t.due.value, { date: formatDate(match.item.dueDate) })
                          : t.noDue}
                      </Typography>
                    </Box>
                    <Box>
                      <Typography variant="body2">
                        {payeeName(
                          match.transaction.counterpartyName?.trim() ||
                            match.transaction.paymentPurpose,
                        )}
                      </Typography>
                      <Typography
                        variant="caption"
                        sx={{
                          color: 'text.secondary',
                        }}
                      >
                        {formatDate(match.transaction.date)} ·{' '}
                        <PrivateAmount>
                          {money(match.transaction.amount, match.transaction.currency)}
                        </PrivateAmount>{' '}
                        · {Math.round(match.confidence * 100)}%
                      </Typography>
                    </Box>
                    <Button
                      size="small"
                      variant="contained"
                      disabled={confirming}
                      onClick={() => void confirm(match.itemId, match.transactionId)}
                    >
                      {t.confirm}
                    </Button>
                  </Box>
                ))}
              </Box>
            )}
          </Box>

          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: REPORT_COLUMNS,
              gap: 3,
            }}
          >
            <Box sx={card}>
              <Typography
                variant="subtitle1"
                sx={{
                  fontWeight: 500,
                  mb: 1.5,
                }}
              >
                {t.ageing}
              </Typography>
              <AgeingTable
                ageing={data.ageing}
                money={money}
                currency={data.currency}
                convertedCurrencies={data.convertedCurrencies}
                missingRates={data.missingRates}
                missing={data.missing}
              />
            </Box>

            <Box sx={card}>
              <Typography
                variant="subtitle1"
                sx={{
                  fontWeight: 500,
                  mb: 1.5,
                }}
              >
                {t.unmatched}
              </Typography>
              <Typography
                variant="caption"
                sx={{
                  color: 'text.secondary',
                  display: 'block',
                  mb: 1,
                }}
              >
                {fill(t.unmatchedRows.value, { count: String(data.unmatchedRowCount) })}
              </Typography>
              <Box sx={{ display: 'grid', gap: 0.5 }}>
                {data.unmatchedItems.slice(0, 20).map(item => (
                  <Typography key={item.id} variant="body2">
                    {item.vendor} ·{' '}
                    <PrivateAmount>{money(item.amount, item.currency)}</PrivateAmount> ·{' '}
                    {item.dueDate ? fill(t.due.value, { date: formatDate(item.dueDate) }) : t.noDue}
                  </Typography>
                ))}
              </Box>
            </Box>
          </Box>

          {data.duplicates.length > 0 && (
            <Box sx={card}>
              <Typography
                variant="subtitle1"
                sx={{
                  fontWeight: 500,
                  mb: 1.5,
                }}
              >
                {t.duplicates}
              </Typography>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                {data.duplicates.map(group => (
                  <Chip
                    key={`${group.vendor}:${group.amount}`}
                    color="warning"
                    variant="outlined"
                    label={fillTemplateNodes(
                      fill(t.duplicateRow.value, {
                        vendor: group.vendor,
                        count: String(group.itemIds.length),
                      }),
                      { amount: money(group.amount, group.currency) },
                    )}
                  />
                ))}
              </Box>
            </Box>
          )}
        </Box>
      )}
    </Box>
  );
}
