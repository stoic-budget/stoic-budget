'use client';

import Box from '@mui/material/Box';
import MuiButton from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import Link from 'next/link';
import { useState } from 'react';
import { formatDate } from '@/app/components/transactions/helpers/transactionFormatters';
import { FULL_SCREEN_ON_PHONE, ModalFooter, ModalShell } from '@/app/components/ui/modal-shell';
import { PrivateAmount } from '@/app/components/ui/private-amount';
import { useIntlayer, useLocale } from '@/app/i18n';
import { getApiErrorMessage } from '@/app/lib/api-error';
import type { SmsTransactions } from '@/app/lib/contracts';
import { formatMoney } from '@/app/lib/format-money';
import { localizeStatementCategoryName } from '@/app/lib/statement-categories';
import { useSmsPaste } from './useSmsPaste';

type Created = SmsTransactions['created'][number];
type Reason = SmsTransactions['skipped'][number]['reason'];

const MUTED = { color: 'var(--text-muted)', fontSize: 13 } as const;

function CreatedRow({ row, locale }: { row: Created; locale: string }) {
  const t = useIntlayer('smsPaste');
  const money = formatMoney(row.amount, row.currency, locale);
  // A default category is stored in the workspace's first language: shown in the person's own.
  const category = row.categoryName
    ? localizeStatementCategoryName(row.categoryName, locale)
    : null;
  const details = [formatDate(row.date, locale), row.walletName, category]
    .filter(Boolean)
    .join(' · ');
  return (
    <Box sx={{ py: 1.25, borderBottom: '1px solid var(--border)' }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
        <Typography sx={{ fontSize: 15, fontWeight: 500 }}>{row.merchant ?? '—'}</Typography>
        <Typography sx={{ fontSize: 15, fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}>
          <PrivateAmount>{row.direction === 'debit' ? `−${money}` : `+${money}`}</PrivateAmount>
        </Typography>
      </Box>
      <Typography sx={MUTED}>{details}</Typography>
      {row.repeatsBankRow ? <Typography sx={MUTED}>{t.repeatsBankRow.value}</Typography> : null}
    </Box>
  );
}

function Result({ result, locale }: { result: SmsTransactions; locale: string }) {
  const t = useIntlayer('smsPaste');
  const reasons: Record<Reason, string> = {
    otp: t.reasons.otp.value,
    promo: t.reasons.promo.value,
    notice: t.reasons.notice.value,
    failed: t.reasons.failed.value,
    no_amount: t.reasons.noAmount.value,
    no_direction: t.reasons.noDirection.value,
    wallet_currency: t.reasons.walletCurrency.value,
    duplicate: t.reasons.duplicate.value,
    too_many: t.reasons.tooMany.value,
    too_large: t.reasons.tooLarge.value,
  };
  return (
    <Box>
      {result.created.length > 0 ? <Typography sx={MUTED}>{t.addedHint.value}</Typography> : null}
      {result.created.map(row => (
        <CreatedRow key={row.transactionId} row={row} locale={locale} />
      ))}
      {result.skipped.length > 0 ? (
        <Box sx={{ mt: result.created.length > 0 ? 2 : 0 }}>
          {/* With nothing added the dialog's title already says so. */}
          {result.created.length > 0 ? (
            <Typography sx={{ fontSize: 15, fontWeight: 500 }}>{t.notAdded.value}</Typography>
          ) : null}
          {result.skipped.map(item => (
            <Typography key={item.index} sx={MUTED}>
              {t.message.value} {item.index + 1}: {reasons[item.reason]}
            </Typography>
          ))}
        </Box>
      ) : null}
    </Box>
  );
}

/**
 * Paste one bank message or several (a blank line between them): each becomes
 * an unconfirmed row in Review, on the account its card names. The answer
 * lists what was added and why the rest was not, with a way to take it back.
 * Mounted afresh for each opening (the host keys it), so it starts empty.
 */
export function SmsPasteDialog(props: {
  open: boolean;
  initialText: string;
  onClose: () => void;
}): React.JSX.Element {
  const t = useIntlayer('smsPaste');
  const { locale } = useLocale();
  const [text, setText] = useState(props.initialText);
  const sms = useSmsPaste();

  const error = sms.addError ?? sms.undoError;
  // Closed while it saves, the answer and its Undo would be lost.
  const busy = sms.adding || sms.undoing;
  const close = () => {
    if (!busy) {
      props.onClose();
    }
  };
  const result = sms.result;
  const footer = result ? (
    <ModalFooter>
      {result.created.length > 0 ? (
        <MuiButton
          variant="text"
          onClick={() => sms.undo()}
          disabled={sms.undoing}
          sx={{ color: 'var(--money-down)', fontWeight: 500, mr: 'auto' }}
        >
          {t.undo.value}
        </MuiButton>
      ) : null}
      <MuiButton variant="text" component={Link} href="/review" onClick={props.onClose}>
        {t.openReview.value}
      </MuiButton>
      <MuiButton variant="contained" onClick={props.onClose}>
        {t.done.value}
      </MuiButton>
    </ModalFooter>
  ) : (
    <ModalFooter
      onCancel={busy ? undefined : props.onClose}
      onConfirm={() => sms.add(text)}
      confirmText={t.add.value}
      isConfirmLoading={sms.adding}
      isConfirmDisabled={!text.trim() || sms.adding}
    />
  );

  return (
    <ModalShell
      isOpen={props.open}
      onClose={close}
      closeOnBackdropClick={!busy}
      closeOnEscape={!busy}
      title={
        !result ? t.title.value : result.created.length > 0 ? t.resultTitle.value : t.notAdded.value
      }
      size="sm"
      paperSx={FULL_SCREEN_ON_PHONE}
      footer={footer}
      demoNotice
    >
      {result ? (
        <Result result={result} locale={String(locale)} />
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          <Typography component="label" htmlFor="sms-paste-text" sx={MUTED}>
            {t.fieldLabel.value}
          </Typography>
          <TextField
            id="sms-paste-text"
            multiline
            minRows={5}
            maxRows={14}
            autoFocus
            value={text}
            onChange={event => setText(event.target.value)}
            slotProps={{ htmlInput: { maxLength: 4000 } }}
          />
          <Typography sx={MUTED}>{t.hint.value}</Typography>
        </Box>
      )}
      {error ? (
        <Typography role="alert" sx={{ ...MUTED, color: 'var(--money-down)', mt: 1.5 }}>
          {getApiErrorMessage(error)}
        </Typography>
      ) : null}
    </ModalShell>
  );
}
