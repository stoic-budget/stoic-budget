'use client';

import { fillTemplateNodes } from '@/app/components/ui/private-amount';
import { useCurrencyDisplay } from '@/app/contexts/CurrencyDisplayContext';
import { useIntlayer, useLocale } from '@/app/i18n';
import { rowCurrency } from '@/app/lib/currency';
import { formatAmount } from './helpers/transactionFormatters';
import { TransferCandidateButton } from './TransferCandidateButton';
import type { Transaction } from './types';

/** A fee over this share of the sent amount is not a fee; the same limit the server keeps. */
const FEE_MAX_SHARE = 0.05;

/** What the transfer lost on the way, when `row` and `candidate` are its two legs in one currency. */
function feeBetween(row: Transaction, candidate: Transaction): number | null {
  if ((row.currency || '').toUpperCase() !== (candidate.currency || '').toUpperCase()) return null;
  if (row.transactionType === candidate.transactionType) return null;
  const [sent, received] = row.transactionType === 'expense' ? [row, candidate] : [candidate, row];
  const fee = Math.round((Math.abs(sent.amount) - Math.abs(received.amount)) * 100) / 100;
  return fee > 0 && fee <= Math.abs(sent.amount) * FEE_MAX_SHARE ? fee : null;
}

interface TransferCandidatesProps {
  transaction: Transaction;
  candidates: Transaction[];
  mode: 'transfer' | 'reimbursement';
  saving: boolean;
  onLinkTransfer: (otherId: string, bookFee: boolean) => void;
  onLinkReimbursement: (expenseId: string) => void;
  onCancel: () => void;
}

/** The rows the open one may be linked to by hand; a transfer that lost a fee can book it. */
export function TransferCandidates({
  transaction,
  candidates,
  mode,
  saving,
  onLinkTransfer,
  onLinkReimbursement,
  onCancel,
}: TransferCandidatesProps): React.JSX.Element {
  const t = useIntlayer('transactionsDrawer');
  const fee = useIntlayer('transferFee');
  const { locale } = useLocale();
  const { workspaceCurrency } = useCurrencyDisplay();
  const reimbursement = mode === 'reimbursement';
  return (
    <div className="seneca-tx-detail__section" data-testid="transfer-candidates">
      <div className="seneca-tx-detail__label">
        {reimbursement ? t.reimbursement.pick.value : t.transfer.pick.value}
      </div>
      {candidates.length === 0 ? (
        <div className="seneca-tx-detail__value">
          {reimbursement ? t.reimbursement.noCandidates.value : t.transfer.noCandidates.value}
        </div>
      ) : (
        candidates.map(candidate => {
          const currency = rowCurrency(
            candidate.currency || transaction.currency,
            workspaceCurrency,
          );
          const lost = reimbursement ? null : feeBetween(transaction, candidate);
          return (
            <div key={candidate.id}>
              <TransferCandidateButton
                candidate={candidate}
                currency={currency}
                disabled={saving}
                onPick={() =>
                  reimbursement
                    ? onLinkReimbursement(candidate.id)
                    : onLinkTransfer(candidate.id, false)
                }
              />
              {lost !== null && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => onLinkTransfer(candidate.id, true)}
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
        })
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
