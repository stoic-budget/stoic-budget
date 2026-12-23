'use client';

import { useIntlayer, useLocale } from '@/app/i18n';
import { formatMoney } from '@/app/lib/format-money';
import { fillTemplateNodes, PrivateAmount } from '../ui/private-amount';
import { type PairLegOnDelete, useDeletePreview } from './hooks/useDeletePreview';
import type { Transaction } from './types';

/**
 * The delete, asked once more in the drawer's footer. On one leg of a transfer
 * or refund it also says what becomes of the other leg (#1724): it stays and
 * counts as income or spending from then on, or it is deleted with this one.
 * Delete waits until that is known, so a quick tap never skips the sentence.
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
  const legs = preview ? [...preview.released, ...preview.deletedWith] : [];

  return (
    <div className="seneca-tx-footer">
      <div className="seneca-tx-footer__question">
        {t.sheet.deleteQuestion}
        {legs.map(leg => (
          <p key={leg.id} className="seneca-tx-footer__note">
            <LegSentence leg={leg} goes={preview?.deletedWith.includes(leg) ?? false} />
          </p>
        ))}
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
        disabled={busy || loading}
      >
        {t.sheet.delete}
      </button>
    </div>
  );
}

/** "The transaction linked to this one, −$500.00 in Checking, stays and will count as spending." */
function LegSentence({ leg, goes }: { leg: PairLegOnDelete; goes: boolean }): React.JSX.Element {
  const t = useIntlayer('transactionsDrawer');
  const { locale } = useLocale();
  const sentence = goes
    ? t.sheet.deleteLinkedGoes
    : {
        spending: t.sheet.deleteLinkedSpending,
        income: t.sheet.deleteLinkedIncome,
        refund: t.sheet.deleteLinkedRefund,
        none: t.sheet.deleteLinkedUnlinked,
      }[leg.countsAs ?? 'none'];
  const amount = `${leg.side === 'in' ? '+' : '−'}${formatMoney(Number(leg.amount), leg.currency, locale)}`;
  const where = leg.account
    ? // A function, so a "$" in an account name is not read as a replacement pattern.
      fillTemplateNodes(
        t.sheet.deletePairLeg.value.replace('{{account}}', () => leg.account ?? ''),
        { amount },
      )
    : [<PrivateAmount key="amount">{amount}</PrivateAmount>];
  const [before, after = ''] = sentence.value.split('{{leg}}');
  return (
    <>
      {before}
      {where}
      {after}
    </>
  );
}
