'use client';

import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import { fillTemplateNodes, PrivateAmount } from '@/app/components/ui/private-amount';
import type { CurrencySum } from '../helpers/currency-sums';

type StatementSummaryCardsProps = {
  opening: number | null;
  /** One sum per currency when the rows have more than one: they are never added up. */
  expense: number | CurrencySum[];
  income: number | CurrencySum[];
  closing: number | null;
  /** The closing balance the bank printed, to check ours against. */
  bankClosing: number | null;
  closingMatches: boolean;
  currency: string | null;
  formatNumber: (n?: number | null, own?: string | null) => string;
  labels: Record<string, { value?: string } | undefined>;
};

/**
 * Summary: the figures in ink, the currency beside them, and the closing
 * balance they add up to, checked against the one the bank printed — the
 * plainest sign the statement was read right.
 */
export function StatementSummaryCards({
  opening,
  expense,
  income,
  closing,
  bankClosing,
  closingMatches,
  currency,
  formatNumber,
  labels,
}: StatementSummaryCardsProps): React.ReactElement {
  const cards: Array<{ key: string; label?: string; value: number | CurrencySum[] | null }> = [
    { key: 'start', label: labels.balanceStart?.value, value: opening },
    { key: 'expense', label: labels.expenses?.value, value: expense },
    { key: 'income', label: labels.income?.value, value: income },
    { key: 'end', label: labels.closingBalance?.value, value: closing },
  ];
  return (
    <Box
      sx={{
        mb: 2,
        display: 'grid',
        gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', md: 'repeat(4, 1fr)' },
        gap: 2,
      }}
    >
      {cards.map(({ key, label, value }) => (
        <Paper
          key={key}
          elevation={0}
          sx={{
            border: '1px solid',
            borderColor: 'divider',
            p: 2,
          }}
        >
          <Typography sx={{ fontSize: 13, color: 'var(--text-muted)' }}>{label}</Typography>
          <Typography
            component="div"
            sx={{ fontSize: 16, fontWeight: 500, mt: 0.5, fontVariantNumeric: 'tabular-nums' }}
          >
            {Array.isArray(value) ? (
              value.map(sum => (
                <Box key={sum.currency}>
                  <PrivateAmount>{formatNumber(sum.amount, sum.currency)}</PrivateAmount>{' '}
                  {sum.currency}
                </Box>
              ))
            ) : value === null ? (
              // No closing balance can be told from rows in two currencies.
              key === 'end' && Array.isArray(expense) ? (
                '—'
              ) : (
                labels.notSpecified?.value
              )
            ) : (
              <>
                <PrivateAmount>{formatNumber(value)}</PrivateAmount>
                {currency ? (
                  <Box
                    component="span"
                    sx={{ fontSize: 13, fontWeight: 400, color: 'var(--muted-foreground)' }}
                  >
                    {' '}
                    {currency}
                  </Box>
                ) : null}
              </>
            )}
          </Typography>
          {key === 'end' && closing !== null && bankClosing !== null ? (
            <Typography
              component="div"
              sx={{
                mt: 0.5,
                fontSize: 13,
                color: 'var(--text-muted)',
                display: 'flex',
                alignItems: 'center',
                gap: 0.75,
              }}
            >
              <Box
                aria-hidden
                sx={{
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  bgcolor: closingMatches ? 'var(--money-up)' : 'var(--attention)',
                }}
              />
              {closingMatches
                ? labels.closingMatches?.value
                : fillTemplateNodes(labels.closingBankSays?.value ?? '', {
                    amount: formatNumber(bankClosing),
                  })}
            </Typography>
          ) : null}
        </Paper>
      ))}
    </Box>
  );
}
