'use client';

import { PrivateAmount } from '@/app/components/ui/private-amount';
import { useLocale } from '@/app/i18n';
import { usePayeeName } from '@/app/lib/use-payee-name';
import { formatAmount, formatDate } from './helpers/transactionFormatters';
import type { Transaction } from './types';

/** One row the open transaction can be linked to, as a line: day, payee and amount. */
export function TransferCandidateButton({
  candidate,
  currency,
  disabled,
  onPick,
}: {
  candidate: Transaction;
  currency: string;
  disabled: boolean;
  onPick: () => void;
}): React.JSX.Element {
  const { locale } = useLocale();
  const payeeName = usePayeeName();
  return (
    <button
      type="button"
      onClick={onPick}
      disabled={disabled}
      className="seneca-tx-detail__ignore-btn"
      style={{ display: 'block', width: '100%', textAlign: 'left', marginTop: 6 }}
    >
      {formatDate(candidate.transactionDate, locale)} · {payeeName(candidate.counterpartyName)} ·{' '}
      <PrivateAmount>{formatAmount(Math.abs(candidate.amount), currency, locale)}</PrivateAmount>
    </button>
  );
}
