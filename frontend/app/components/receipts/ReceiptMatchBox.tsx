'use client';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { PrivateAmount } from '@/app/components/ui/private-amount';
import { useIntlayer } from '@/app/i18n';
import type { ReceiptMatchCandidate, ReceiptTransactionMatch } from '@/app/lib/api';
import { formatMoney } from '@/app/lib/format-money';
import { usePayeeName } from '@/app/lib/use-payee-name';
import { formatStoredDate } from '@/app/lib/user-format-store';

interface Props {
  match: ReceiptTransactionMatch;
  /** The suggestion's rows as the server last listed them; none before it answered. */
  candidates: ReceiptMatchCandidate[];
  saving: boolean;
  /** Approves through the page's own flow with the given target. */
  onApprove: (options: { transactionId?: string | null }) => Promise<void>;
}

/** The bank row a receipt waiting for approval was matched to, with the two ways to approve it. */
export function ReceiptMatchBox({ match, candidates, saving, onApprove }: Props) {
  const t = useIntlayer('receiptDocumentPage');
  const payeeName = usePayeeName();
  const locale = typeof navigator === 'undefined' ? 'en' : navigator.language;
  return (
    <>
      <Typography variant="subtitle2">
        {match.kind === 'multi' ? t.matchMulti.value : t.matchTitle.value}
      </Typography>
      <Typography
        variant="caption"
        sx={{
          color: 'text.secondary',
        }}
      >
        {t.matchHelp.value}
      </Typography>
      {candidates.map(row => (
        <Typography key={row.id} variant="body2">
          {formatStoredDate(row.transactionDate.slice(0, 10))} ·{' '}
          {payeeName(row.counterpartyName)} ·{' '}
          <PrivateAmount>{formatMoney(row.amount, row.currency, locale)}</PrivateAmount>
        </Typography>
      ))}
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
        <Button
          size="small"
          variant="contained"
          disabled={saving || !candidates[0]}
          // The row on screen, never the stored suggestion: with no row shown nothing is attached.
          onClick={() => candidates[0] && void onApprove({ transactionId: candidates[0].id })}
        >
          {t.approveAttach.value}
        </Button>
        <Button
          size="small"
          variant="outlined"
          disabled={saving}
          onClick={() => void onApprove({ transactionId: null })}
        >
          {t.approveNew.value}
        </Button>
      </Box>
    </>
  );
}
