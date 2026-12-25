'use client';

import { useIntlayer } from '@/app/i18n';
import type { ListPeriod } from '../all-transactions';
import type { TransactionFilters } from '../transaction-filters';
import { useTransactionTotals } from '../use-transaction-totals';
import { TransactionTotalsLine } from './TransactionTotalsLine';

/** The rows a filter holds and what they add up to, above the list; only while something is filtered. */
export function FilterTotals({
  period,
  filters,
}: {
  period: ListPeriod;
  filters: TransactionFilters;
}) {
  const t = useIntlayer('transactionTotals');
  const totals = useTransactionTotals({ period, filters, enabled: true });
  return (
    <>
      <p className="seneca-all-tx__muted" role="status" style={{ margin: '0 0 8px', fontSize: 13 }}>
        <TransactionTotalsLine
          lead={t.rows.value.replace('{{count}}', String(totals.data?.rows ?? '…'))}
          totals={totals.data}
        />
      </p>
      {/* One side is what a Payees line opens: its rows are more than the payments it counts. */}
      {filters.side && (
        <p className="seneca-all-tx__muted" style={{ margin: '0 0 8px', fontSize: 12 }}>
          {t.payeesNote}
        </p>
      )}
    </>
  );
}
