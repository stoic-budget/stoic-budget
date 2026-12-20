'use client';

import { useIntlayer, useLocale } from '@/app/i18n';
import { usePayeeName } from '@/app/lib/use-payee-name';
import { formatDate } from './helpers/transactionFormatters';
import type { Transaction } from './types';

/**
 * "Reimburses: 10 Dec · Friend One", on a row that pays back an expense; "Private" when
 * that expense is another member's. A part paid back says so: it lowers the expense's
 * spending, while the whole of it pairs the two rows.
 */
export function ReimbursesLine({ transaction }: { transaction: Transaction }) {
  const t = useIntlayer('transactionsDrawer');
  const { locale } = useLocale();
  const payeeName = usePayeeName();
  const expense = transaction.reimbursementOf;
  if (!expense) return null;
  const named =
    expense.hidden || !expense.transactionDate
      ? t.reimbursement.privateExpense.value
      : `${formatDate(expense.transactionDate, locale)} · ${payeeName(expense.counterpartyName)}`;
  return (
    <div
      className="seneca-tx-detail__value"
      style={{ fontSize: 12, color: 'var(--muted-foreground)' }}
      data-testid="reimburses"
    >
      {t.reimbursement.reimburses.value}: {named}
      {transaction.transferPairId ? '' : ` · ${t.reimbursement.partial.value}`}
    </div>
  );
}
