'use client';

import { fillTemplateNodes } from '@/app/components/ui/private-amount';
import { useCurrencyDisplay } from '@/app/contexts/CurrencyDisplayContext';
import { useIntlayer, useLocale } from '@/app/i18n';
import { rowCurrency } from '@/app/lib/currency';
import { formatAmount } from './helpers/transactionFormatters';
import { feeBetween } from './helpers/transferFee';
import type { LinkMode } from './hooks/useTransferLink';
import { TransferCandidateButton } from './TransferCandidateButton';
import type { Transaction } from './types';

interface Props {
  transaction: Transaction;
  candidates: Transaction[];
  /** Expenses someone still owes for: offered first, under their own heading. */
  owedIds: ReadonlySet<string>;
  mode: LinkMode;
  saving: boolean;
  onPick: (candidate: Transaction) => void;
  /** A transfer that lost a fee on the way can be linked with the difference booked as one. */
  onPickWithFee?: (candidate: Transaction) => void;
  onCancel: () => void;
}

/** The rows the open transaction can be linked to: the other leg of a transfer, or the expense it pays back. */
export function LinkCandidatesPicker({
  transaction,
  candidates,
  owedIds,
  mode,
  saving,
  onPick,
  onPickWithFee,
  onCancel,
}: Props) {
  const t = useIntlayer('transactionsDrawer');
  const fee = useIntlayer('transferFee');
  const { locale } = useLocale();
  const { workspaceCurrency } = useCurrencyDisplay();
  const reimbursement = mode === 'reimbursement';
  const owed = candidates.filter(candidate => owedIds.has(candidate.id));
  const others = candidates.filter(candidate => !owedIds.has(candidate.id));
  const button = (candidate: Transaction) => {
    const currency = rowCurrency(candidate.currency || transaction.currency, workspaceCurrency);
    const lost = reimbursement || !onPickWithFee ? null : feeBetween(transaction, candidate);
    return (
      <div key={candidate.id}>
        <TransferCandidateButton
          candidate={candidate}
          currency={currency}
          disabled={saving}
          onPick={() => onPick(candidate)}
        />
        {lost !== null && onPickWithFee && (
          <button
            type="button"
            disabled={saving}
            onClick={() => onPickWithFee(candidate)}
            className="seneca-tx-detail__ignore-btn"
            style={{ display: 'block', width: '100%', textAlign: 'left', marginTop: 2 }}
          >
            {fillTemplateNodes(fee.linkWithFee.value, {
              fee: formatAmount(lost, currency, locale),
            })}
          </button>
        )}
      </div>
    );
  };
  const headingStyle = { marginTop: 10 };

  return (
    <div className="seneca-tx-detail__section" data-testid="transfer-candidates">
      <div className="seneca-tx-detail__label">
        {reimbursement ? t.reimbursement.pick.value : t.transfer.pick.value}
      </div>
      {candidates.length === 0 ? (
        <div className="seneca-tx-detail__value">
          {reimbursement ? t.reimbursement.noCandidates.value : t.transfer.noCandidates.value}
        </div>
      ) : owed.length > 0 ? (
        <>
          <div
            className="seneca-tx-detail__field-label"
            style={headingStyle}
            data-testid="owed-candidates"
          >
            {t.reimbursement.owedHeading.value}
          </div>
          {owed.map(button)}
          {others.length > 0 && (
            <div
              className="seneca-tx-detail__field-label"
              style={headingStyle}
              data-testid="other-candidates"
            >
              {t.reimbursement.otherHeading.value}
            </div>
          )}
          {others.map(button)}
        </>
      ) : (
        candidates.map(button)
      )}
      <button
        type="button"
        onClick={onCancel}
        className="seneca-tx-detail__ignore-btn"
        style={{ marginTop: 6 }}
      >
        {t.transfer.cancel.value}
      </button>
    </div>
  );
}
