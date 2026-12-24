'use client';

import { useIntlayer, useLocale } from '@/app/i18n';
import { formatMoney } from '@/app/lib/format-money';
import { fillTemplateNodes, PrivateAmount } from '../ui/private-amount';
import { type PairLegOnDelete, useDeletePreview } from './hooks/useDeletePreview';
import type { Transaction } from './types';

type Sheet = ReturnType<typeof useIntlayer<'transactionsDrawer'>>['sheet'];

/**
 * The delete, asked once more in the drawer's footer. On one leg of a transfer
 * or refund it also says what becomes of the rows around it (#1724): the other
 * leg stays and counts as income or spending from then on (or in no total), or
 * goes with this one; a fee booked beside the transfer goes too; repayments of
 * the leg that stays start to count, and so do repayments of this one (as
 * income, or a refund). Delete waits until that is known, so a
 * quick tap never skips the sentence, and stays off when the delete would be
 * refused (another member's private row).
 */
export function TransactionDeleteConfirm({
  transaction,
  busy,
  onCancel,
  onDelete,
}: {
  transaction: Transaction;
  busy: boolean;
  onCancel: () => void;
  onDelete: () => void;
}): React.JSX.Element {
  const t = useIntlayer('transactionsDrawer');
  const { preview, loading, failed } = useDeletePreview(
    transaction.id,
    Boolean(transaction.transferPairId),
  );
  const refused = preview?.writable === false;
  const lines: Array<{ leg: PairLegOnDelete; sentence: { value: string } }> = preview
    ? [
        ...preview.released.map(leg => ({ leg, sentence: releasedSentence(t.sheet, leg) })),
        ...preview.deletedWith.map(leg => ({ leg, sentence: t.sheet.deleteLinkedGoes })),
        ...preview.feesDeleted.map(leg => ({ leg, sentence: t.sheet.deleteFeeGoes })),
        ...preview.repaymentsCounting.map(leg => ({
          leg,
          sentence: t.sheet.deleteRepaymentCounts,
        })),
        ...preview.repaymentsReleased.map(leg => ({
          leg,
          sentence:
            leg.countsAs === 'refund'
              ? t.sheet.deleteOwnRepaymentRefund
              : t.sheet.deleteOwnRepaymentIncome,
        })),
      ]
    : [];

  return (
    <div className="seneca-tx-footer">
      <div className="seneca-tx-footer__question">
        {t.sheet.deleteQuestion}
        {lines.map(({ leg, sentence }) => (
          <p key={leg.id} className="seneca-tx-footer__note">
            <LegSentence leg={leg} sentence={sentence.value} />
          </p>
        ))}
        {refused && <p className="seneca-tx-footer__note">{t.sheet.deleteNotYours}</p>}
        {/* Not knowing is said, not left out: the delete itself still works. */}
        {failed && <p className="seneca-tx-footer__note">{t.sheet.deleteLinkedUnknown}</p>}
      </div>
      <button
        type="button"
        className="seneca-tx-footer__text-btn"
        onClick={onCancel}
        disabled={busy}
      >
        {t.transfer.cancel}
      </button>
      <button
        type="button"
        className="seneca-tx-footer__danger-btn"
        onClick={onDelete}
        disabled={busy || loading || refused}
      >
        {t.sheet.delete}
      </button>
    </div>
  );
}

/** What a released leg becomes: counted on a side, or in no total (and why, when it waits in Review). */
function releasedSentence(sheet: Sheet, leg: PairLegOnDelete): { value: string } {
  if (leg.countsAs === 'spending') return sheet.deleteLinkedSpending;
  if (leg.countsAs === 'income') return sheet.deleteLinkedIncome;
  if (leg.countsAs === 'refund') return sheet.deleteLinkedRefund;
  return leg.inReview ? sheet.deleteLinkedInReview : sheet.deleteLinkedUnlinked;
}

/** "The transaction linked to this one, −$500.00 in Checking, stays and will count as spending." */
function LegSentence({
  leg,
  sentence,
}: {
  leg: PairLegOnDelete;
  sentence: string;
}): React.JSX.Element {
  const t = useIntlayer('transactionsDrawer');
  const { locale } = useLocale();
  const amount = `${leg.side === 'in' ? '+' : '−'}${formatMoney(Number(leg.amount), leg.currency, locale)}`;
  const where = leg.account
    ? // A function, so a "$" in an account name is not read as a replacement pattern.
      fillTemplateNodes(
        t.sheet.deletePairLeg.value.replace('{{account}}', () => leg.account ?? ''),
        { amount },
      )
    : [<PrivateAmount key="amount">{amount}</PrivateAmount>];
  const [before, after = ''] = sentence.split('{{leg}}');
  return (
    <>
      {before}
      {where}
      {after}
    </>
  );
}
