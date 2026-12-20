'use client';

import { useCurrencyDisplay } from '@/app/contexts/CurrencyDisplayContext';
import { useIntlayer } from '@/app/i18n';
import { rowCurrency } from '@/app/lib/currency';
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
  onCancel,
}: Props) {
  const t = useIntlayer('transactionsDrawer');
  const { workspaceCurrency } = useCurrencyDisplay();
  const reimbursement = mode === 'reimbursement';
  const owed = candidates.filter(candidate => owedIds.has(candidate.id));
  const others = candidates.filter(candidate => !owedIds.has(candidate.id));
  const button = (candidate: Transaction) => (
    <TransferCandidateButton
      key={candidate.id}
      candidate={candidate}
      currency={rowCurrency(candidate.currency || transaction.currency, workspaceCurrency)}
      disabled={saving}
      onPick={() => onPick(candidate)}
    />
  );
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
