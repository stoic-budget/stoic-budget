'use client';

import { useIntlayer } from '@/app/i18n';
import { useSetCountsAsFlow, useSettlesBill } from './hooks/useCountsAsFlow';
import type { Transaction } from './types';

/**
 * On a crypto row, in place of "Leave out of budgets": count it as income or
 * spending (a payment made in crypto). A swap or a move between own accounts
 * cannot be counted, nor a row with no price for its day; a row that pays a bill
 * counts already. The reason stands under the tick.
 */
export function CryptoFlowToggle({ transaction }: { transaction: Transaction }) {
  const t = useIntlayer('cryptoFlow');
  const { setCounted, saving } = useSetCountsAsFlow();
  const settlesBill = useSettlesBill(transaction.id);
  const unpriced = !transaction.debit && !transaction.credit;
  const reason = settlesBill
    ? t.settles
    : transaction.transferPairId
      ? t.paired
      : unpriced
        ? t.noAmount
        : t.hint;
  const counted = settlesBill || transaction.countsAsFlow === true;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 16 }}>
      <label className="seneca-tx-detail__check">
        <input
          type="checkbox"
          checked={counted}
          disabled={saving || settlesBill || Boolean(transaction.transferPairId) || unpriced}
          onChange={event => void setCounted([transaction.id], event.target.checked)}
        />
        {t.toggle}
      </label>
      <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>{reason}</span>
    </div>
  );
}
