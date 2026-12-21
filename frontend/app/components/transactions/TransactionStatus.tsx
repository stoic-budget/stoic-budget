'use client';

import type React from 'react';
import { useIntlayer } from '@/app/i18n';
import type { Transaction } from './types';

/**
 * A status is text with a small dot; ochre only where attention is due. A row the bank still
 * holds says so before anything about its approval.
 */
export function TransactionStatus({
  transaction,
}: {
  transaction: Transaction;
}): React.JSX.Element {
  const t = useIntlayer('transactionsDrawer');
  const tPending = useIntlayer('bankPending');
  return (
    <span
      className={`seneca-tx-summary__status${transaction.isVerified && !transaction.isPending ? '' : ' seneca-tx-summary__status--pending'}`}
      title={transaction.isPending ? tPending.hint.value : undefined}
    >
      {transaction.isPending
        ? tPending.badge.value
        : transaction.isVerified
          ? t.sheet.confirmed.value
          : t.sheet.unconfirmed.value}
    </span>
  );
}
