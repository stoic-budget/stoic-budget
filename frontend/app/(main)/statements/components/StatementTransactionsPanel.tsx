'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import toast from 'react-hot-toast';
import { hasChosenCategory, NoCategoryBadge } from '@/app/components/categories/NoCategoryBadge';
import { CategoryIconBadge } from '@/app/components/dashboard/CategoryIconBadge';
import DetailsDrawer from '@/app/components/transactions/DetailsDrawer';
import {
  fromStatementTransaction,
  mapApiRecordToTransaction,
} from '@/app/components/transactions/helpers/transactionMapper';
import { useBulkUpdateCategory } from '@/app/components/transactions/hooks/useBulkUpdateCategory';
import { useRowCurrency } from '@/app/components/transactions/hooks/useRowCurrency';
import type { Transaction } from '@/app/components/transactions/types';
import { PRIVATE_CLASS } from '@/app/components/ui/private-amount';
import { SnapshotSkeleton } from '@/app/components/ui/snapshot-skeleton/SnapshotSkeleton';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { useIntlayer, useLocale } from '@/app/i18n';
import { minorUnitsOf } from '@/app/lib/currency';
import { apiQueryDecoded } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';
import { useCategoryName } from '@/app/lib/use-category-name';
import { usePayeeName } from '@/app/lib/use-payee-name';

const EMPTY_CELL = '—';

// In the currency's own minor units: "12.345KWD", "1,500JPY" (#1139).
const formatAmount = (amount: number, currency: string | undefined): string => {
  const digits = minorUnitsOf(currency);
  return `${new Intl.NumberFormat(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(amount)}${currency ?? ''}`;
};

/**
 * The rows of one statement, opened under its line in Documents. Loaded only
 * when opened; a row opens the same transaction drawer the statement page uses.
 * Review opens it with `unconfirmedOnly`: the rows still waiting there.
 */
export function StatementTransactionsPanel({
  statementId,
  unconfirmedOnly = false,
}: {
  statementId: string;
  unconfirmedOnly?: boolean;
}): React.JSX.Element {
  const workspaceId = useWorkspaceId();
  const rowCurrency = useRowCurrency();
  const { locale } = useLocale();
  const categoryName = useCategoryName();
  const tTable = useIntlayer('transactionsTable');
  const payeeName = usePayeeName();
  const tPage = useIntlayer('transactionsPageView');
  const bulkUpdateCategory = useBulkUpdateCategory();
  const [open, setOpen] = useState<Transaction | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Under the ['transactions'] prefix, so a category change anywhere refreshes it.
  const rowsQuery = useQuery({
    queryKey: queryKeys.transactions({ workspaceId, params: { statementId } }),
    queryFn: async ({ signal }) => {
      const details = await apiQueryDecoded({
        url: `/storage/files/${statementId}`,
        signal,
        contract: 'StorageFileDetails',
      });
      return {
        statement: details.statement,
        rows: details.transactions.map(tx =>
          mapApiRecordToTransaction(fromStatementTransaction(tx)),
        ),
      };
    },
    enabled: Boolean(workspaceId),
  });
  const categoriesQuery = useQuery({
    queryKey: queryKeys.categories(workspaceId),
    queryFn: ({ signal }) =>
      apiQueryDecoded({ url: '/categories', signal, contract: 'CategoryList' }),
    staleTime: 5 * 60_000,
    enabled: Boolean(workspaceId),
  });
  const categories = categoriesQuery.data ?? [];
  const dateFormat = new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
  });

  const openRow = (tx: Transaction): void => {
    setOpen(tx);
    setDrawerOpen(true);
  };
  // The row stays in the drawer until its close animation is over.
  const closeDrawer = (): void => {
    setDrawerOpen(false);
    setTimeout(() => setOpen(null), 300);
  };
  const updateCategory = async (txId: string, categoryId: string): Promise<void> => {
    const successMessage = tPage.categoryUpdated.value;
    const failureMessage = tPage.categoryUpdateFailed.value;
    await bulkUpdateCategory.mutateAsync({ txIds: [txId], categoryId }).then(
      () => {
        toast.success(successMessage);
        closeDrawer();
      },
      // The drawer stays open on failure so the choice can be retried.
      () => toast.error(failureMessage),
    );
  };

  const rows = (rowsQuery.data?.rows ?? []).filter(tx => !(unconfirmedOnly && tx.isVerified));
  // The drawer shows the row as the list last loaded it, so a change saved
  // from the drawer (left out of budgets) shows there once the list refreshes.
  const drawerRow = open ? (rowsQuery.data?.rows.find(tx => tx.id === open.id) ?? open) : null;
  const statement = rowsQuery.data?.statement;
  // The drawer names the document the row came from and opens it.
  const source = statement
    ? {
        href: `/statements/${statement.id}/edit`,
        name: statement.fileName,
        // Only the last four digits of an account number are ever shown.
        account:
          [
            statement.bankName,
            statement.accountNumber && `••••${statement.accountNumber.slice(-4)}`,
          ]
            .filter(Boolean)
            .join(' · ') || null,
      }
    : undefined;

  return (
    <div className="seneca-stmt-tx-panel">
      {rowsQuery.isPending ? (
        <SnapshotSkeleton id="statement-transactions" loading fallback="list" />
      ) : rows.length === 0 ? (
        <div className="seneca-stmt-tx-panel__state">{tTable.noResults}</div>
      ) : (
        <SnapshotSkeleton id="statement-transactions" loading={false}>
          {rows.map(tx => {
            const isIncome = tx.credit > 0 && !(tx.debit > 0);
            const icon = categories.find(cat => cat.id === tx.category?.id)?.icon;
            return (
              <button
                key={tx.id}
                type="button"
                className="seneca-stmt-tx-panel__row"
                onClick={() => openRow(tx)}
              >
                <span className="seneca-stmt-tx-panel__date">
                  {dateFormat.format(new Date(`${tx.transactionDate.slice(0, 10)}T00:00:00`))}
                </span>
                <span className="seneca-stmt-tx-panel__name">
                  {tx.isPrivate ? EMPTY_CELL : payeeName(tx.counterpartyName)}
                </span>
                <span className="seneca-stmt-tx-panel__category">
                  {tx.category && hasChosenCategory(tx.category.name) ? (
                    <>
                      <CategoryIconBadge
                        name={tx.category.name}
                        color={tx.category.color}
                        icon={icon}
                        size={18}
                      />
                      <span>{categoryName(tx.category.name)}</span>
                    </>
                  ) : (
                    <NoCategoryBadge size={18} />
                  )}
                </span>
                <span
                  className={`seneca-stmt-tx-panel__amount${isIncome ? ' seneca-stmt-tx-panel__amount--income' : ''} ${PRIVATE_CLASS}`}
                >
                  {isIncome ? '+' : ''}
                  {formatAmount(tx.debit || tx.credit, rowCurrency(tx.currency))}
                </span>
              </button>
            );
          })}
        </SnapshotSkeleton>
      )}
      <DetailsDrawer
        open={drawerOpen}
        transaction={drawerRow}
        categories={categories}
        onClose={closeDrawer}
        onUpdateCategory={updateCategory}
        onSplitDone={async () => {
          closeDrawer();
          void rowsQuery.refetch();
        }}
        source={source}
        onChanged={() => {
          closeDrawer();
          void rowsQuery.refetch();
        }}
      />
    </div>
  );
}
