'use client';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { PrivateAmount } from '@/app/components/ui/private-amount';
import { useIntlayer } from '@/app/i18n';
import type { ReceiptMatchCandidate, ReceiptRecord } from '@/app/lib/api';
import { formatMoney } from '@/app/lib/format-money';
import { usePayeeName } from '@/app/lib/use-payee-name';
import { formatStoredDate } from '@/app/lib/user-format-store';
import { tokens } from '@/lib/theme-tokens';
import { type Money, receiptRowDifference } from './helpers/receipt-row-difference';

interface Props {
  /** The receipt as parsed: its total, its currency (maybe none) and its date. */
  parsed: ReceiptRecord['parsedData'];
  candidates: ReceiptMatchCandidate[];
  saving: boolean;
  /** A suggestion is stored but names a row this person may not read: no "nothing matched" text. */
  unavailable: boolean;
  /** Approves the receipt onto the row picked. */
  onPick: (transactionId: string) => void;
  /** Books the receipt as a new transaction: offered only when `unavailable`, as a deliberate choice. */
  onBookNew: () => void;
}

/**
 * The bank rows near the receipt's date when none was matched by itself: the
 * bank charged another currency, or a tip or a fee was added (#1795). Each row
 * says how it differs from the receipt; picking one attaches the receipt to
 * it, and the row keeps its own amount. Without an amount and a date the
 * server looks for no row, so there is nothing to say.
 */
export function ReceiptRowPicker({
  parsed,
  candidates,
  saving,
  unavailable,
  onPick,
  onBookNew,
}: Props) {
  const t = useIntlayer('receiptRowPicker');
  const payeeName = usePayeeName();
  const locale = typeof navigator === 'undefined' ? 'en' : navigator.language;
  const receipt: Money = {
    amount: Number(parsed?.amount),
    currency: (parsed?.currency ?? '').trim().toUpperCase(),
  };
  if (!(receipt.amount > 0 && parsed?.date)) return null;
  const money = (value: Money) => formatMoney(value.amount, value.currency, locale);
  const plain = (value: number) =>
    value.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const differenceText = (row: ReceiptMatchCandidate): string | null => {
    const difference = receiptRowDifference(receipt, row);
    if (difference.kind === 'none') return null;
    if (difference.kind === 'noCurrency') {
      return t.noCurrency.value.replace('{amount}', plain(receipt.amount));
    }
    if (difference.kind === 'currency') {
      return t.otherCurrency.value.replace('{amount}', money(receipt));
    }
    const gap = money({ amount: difference.amount, currency: receipt.currency });
    return (difference.kind === 'more' ? t.more.value : t.less.value).replace('{amount}', gap);
  };

  return (
    <Box
      data-testid="receipt-row-picker"
      sx={{
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: tokens.radius.md,
        p: 2,
        display: 'grid',
        gap: 1,
      }}
    >
      <Typography variant="subtitle2">{t.title.value}</Typography>
      <Typography variant="caption" sx={{ color: 'text.secondary' }}>
        {unavailable ? t.unavailable.value : candidates.length > 0 ? t.help.value : t.empty.value}
      </Typography>
      {candidates.length > 0 && (
        <Box role="group" aria-label={t.listLabel.value} sx={{ display: 'grid', gap: 0.75 }}>
          {candidates.map(row => {
            const difference = differenceText(row);
            return (
              <Button
                key={row.id}
                variant="outlined"
                color="inherit"
                disabled={saving}
                onClick={() => onPick(row.id)}
                sx={{
                  justifyContent: 'space-between',
                  gap: 2,
                  textAlign: 'left',
                  borderColor: 'divider',
                  borderRadius: tokens.radius.md,
                  py: 1,
                }}
              >
                <Box component="span" sx={{ minWidth: 0 }}>
                  <Typography component="span" variant="body2" noWrap sx={{ display: 'block' }}>
                    {payeeName(row.counterpartyName)}
                  </Typography>
                  <Typography
                    component="span"
                    variant="caption"
                    sx={{ display: 'block', color: 'text.secondary' }}
                  >
                    {formatStoredDate(row.transactionDate)}
                  </Typography>
                </Box>
                <Box component="span" sx={{ textAlign: 'right' }}>
                  <Typography
                    component="span"
                    variant="body2"
                    sx={{
                      display: 'block',
                      fontVariantNumeric: 'tabular-nums',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <PrivateAmount>{money(row)}</PrivateAmount>
                  </Typography>
                  {difference && (
                    <Typography
                      component="span"
                      variant="caption"
                      sx={{ display: 'block', color: 'text.secondary' }}
                    >
                      <PrivateAmount>{difference}</PrivateAmount>
                    </Typography>
                  )}
                </Box>
              </Button>
            );
          })}
        </Box>
      )}
      {unavailable && (
        <Box>
          <Button size="small" variant="outlined" disabled={saving} onClick={onBookNew}>
            {t.bookNew.value}
          </Button>
        </Box>
      )}
    </Box>
  );
}
