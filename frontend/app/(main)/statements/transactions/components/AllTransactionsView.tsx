'use client';

import { useQuery } from '@tanstack/react-query';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useDeferredValue, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { fetchBudgets } from '@/app/(main)/budgets/hooks/useBudgetsPage';
import { Plus } from '@/app/components/icons';
import DetailsDrawer from '@/app/components/transactions/DetailsDrawer';
import {
  fromStatementTransaction,
  mapApiRecordToTransaction,
} from '@/app/components/transactions/helpers/transactionMapper';
import { useSetExcludedFromBudgets } from '@/app/components/transactions/hooks/useBulkExcludeFromBudgets';
import { useBulkUpdateCategory } from '@/app/components/transactions/hooks/useBulkUpdateCategory';
import type { Transaction } from '@/app/components/transactions/types';
import { Button } from '@/app/components/ui/button';
import { LoadError } from '@/app/components/ui/load-error';
import { AppPagination } from '@/app/components/ui/pagination';
import { useWorkspace } from '@/app/contexts/WorkspaceContext';
import { useAttentionFocus } from '@/app/hooks/useAttentionFocus';
import { usePayPeriods } from '@/app/hooks/usePayPeriods';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { useIntlayer, useLocale } from '@/app/i18n';
import { AS_OF_PARAM } from '@/app/lib/as-of-month';
import type { PayPeriodContext } from '@/app/lib/contracts';
import { formatMoney, resolveCurrencyCode } from '@/app/lib/format-money';
import { apiQueryDecoded } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';
import type { FilterSpan } from '../../components/filters/filter-summary';
import { useFilterSummary } from '../../components/filters/useFilterSummary';
import { TransactionsPageTitle } from '../../components/TransactionsPageTitle';
import {
  documentHrefOf,
  type FilterPaymentType,
  type ListedRow,
  type ListPeriod,
  listPeriodFromParams,
  monthBounds,
} from '../all-transactions';
import {
  filtersFromParams,
  filtersKey,
  hasFilters,
  type TransactionFilters,
  withFilters,
} from '../transaction-filters';
import { PAGE_SIZE, useAllTransactions, useTransactionsOverview } from '../use-all-transactions';
import { AllTransactionsTable } from './AllTransactionsTable';
import { FilterTotals } from './FilterTotals';
import { MonthsColumn } from './MonthsColumn';
import { OverviewPies } from './OverviewPies';
import { PaymentTypeFilter } from './PaymentTypeFilter';
import { TransactionFiltersBar } from './TransactionFiltersBar';

function spanOf(period: ListPeriod, payPeriod?: PayPeriodContext): FilterSpan {
  if (period.kind === 'all') {
    return { kind: 'allTime' };
  }
  if (period.kind === 'day') {
    return { kind: 'on', date: new Date(`${period.day}T00:00:00`) };
  }
  const { from, to } = monthBounds(period.month, payPeriod);
  return { kind: 'between', from: new Date(`${from}T00:00:00`), to: new Date(`${to}T00:00:00`) };
}

/**
 * Every booked row of the workspace in one place: what the period was spent
 * on, which accounts it left and where it went, the rows themselves with a
 * running wallet balance, and the months beside them.
 */
export function AllTransactionsView(): React.JSX.Element {
  const t = useIntlayer('allTransactionsPage');
  const tPage = useIntlayer('transactionsPageView');
  const tFilters = useIntlayer('allTransactionsFilters');
  const { locale } = useLocale();
  const summarize = useFilterSummary();
  const router = useRouter();
  const pathname = usePathname();
  // A search hit lands here with `?focus=transaction:<id>`: its row is ringed.
  useAttentionFocus();
  const searchParams = useSearchParams();
  const workspaceId = useWorkspaceId();
  const { currentWorkspace } = useWorkspace();
  const currency = resolveCurrencyCode(currentWorkspace?.currency);
  const { context: payPeriod } = usePayPeriods();
  const period = listPeriodFromParams(searchParams, payPeriod);
  const filters = filtersFromParams(searchParams);
  // The controls follow the address at once; the rows, which take longer to draw, right after.
  const shownParams = useDeferredValue(searchParams);
  const shownPeriod = listPeriodFromParams(shownParams, payPeriod);
  const shownFilters = filtersFromParams(shownParams);
  const periodKey = `${shownPeriod.kind === 'all' ? 'all' : shownPeriod.kind === 'day' ? shownPeriod.day : shownPeriod.month}:${filtersKey(shownFilters)}`;

  // The page and the ticked rows belong to one period and filter; a new one starts afresh.
  const [paging, setPaging] = useState({ periodKey, page: 1 });
  const page = paging.periodKey === periodKey ? paging.page : 1;
  const [selection, setSelection] = useState({ key: '', ids: new Set<string>() });
  const selectionKey = `${periodKey}:${page}`;
  const selected = selection.key === selectionKey ? selection.ids : new Set<string>();
  // The drawer reads its row from the list, so a saved change shows at once;
  // the copy taken on opening covers a row that has left the page.
  const [opened, setOpened] = useState<Transaction | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const list = useAllTransactions(shownPeriod, page, shownFilters);
  const overview = useTransactionsOverview(shownPeriod);
  const categoriesQuery = useQuery({
    queryKey: queryKeys.categories(workspaceId),
    queryFn: ({ signal }) =>
      apiQueryDecoded({ url: '/categories', signal, contract: 'CategoryList' }),
    staleTime: 5 * 60_000,
    enabled: Boolean(workspaceId),
  });
  const budgetsQuery = useQuery({
    queryKey: queryKeys.budgets(workspaceId),
    queryFn: ({ signal }) => fetchBudgets(signal),
    enabled: Boolean(workspaceId),
  });
  const bulkUpdateCategory = useBulkUpdateCategory();
  const { setExcluded } = useSetExcludedFromBudgets();

  const budgetByCategory = useMemo(
    () => new Map((budgetsQuery.data ?? []).map(budget => [budget.categoryId, budget.name])),
    [budgetsQuery.data],
  );
  const rows = list.data?.data ?? [];
  const totalPages = Math.max(1, Math.ceil((list.data?.total ?? 0) / PAGE_SIZE));
  // The pies in the currency their figures are in: a kept answer may still be the old one's.
  const formatAmount = (value: number) =>
    formatMoney(value, overview.data?.currency ?? currency, locale, { fractionDigits: 0 });

  // Not the router: it asks the server for the page first, so a tick would wait for
  // the answer, and a second click before it would start from the old filters.
  const showQuery = (params: URLSearchParams) => {
    const query = params.toString();
    window.history.replaceState(null, '', query ? `${pathname}?${query}` : pathname);
  };

  const goTo = (next: { month?: string; all?: boolean }) => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete('month');
    params.delete('day');
    params.delete('all');
    // A period picked here leaves the dashboard's month: the strip stops naming it.
    params.delete(AS_OF_PARAM);
    if (next.all) {
      params.set('all', '1');
    } else if (next.month) {
      params.set('month', next.month);
    }
    showQuery(params);
  };

  const setFilters = (next: TransactionFilters) =>
    showQuery(withFilters(new URLSearchParams(searchParams.toString()), next));
  const setPaymentType = (next: FilterPaymentType | undefined) =>
    setFilters({ ...filters, paymentType: next });

  const setSelected = (ids: Set<string>) => setSelection({ key: selectionKey, ids });
  const toggle = (id: string) => {
    const ids = new Set(selected);
    if (!ids.delete(id)) {
      ids.add(id);
    }
    setSelected(ids);
  };

  const setCategory = async (ids: string[], categoryId: string): Promise<boolean> => {
    try {
      await bulkUpdateCategory.mutateAsync({ txIds: ids, categoryId });
      toast.success(tPage.categoryUpdated.value);
      return true;
    } catch {
      toast.error(tPage.categoryUpdateFailed.value);
      return false;
    }
  };

  const openRow = (row: ListedRow) => {
    setOpened(mapApiRecordToTransaction(fromStatementTransaction(row)));
    setDrawerOpen(true);
  };
  // The row stays in the drawer until its close animation is over.
  const closeDrawer = () => {
    setDrawerOpen(false);
    setTimeout(() => setOpened(null), 300);
  };
  const liveRow = opened ? rows.find(row => row.id === opened.id) : undefined;
  const open = useMemo(
    () => (liveRow ? mapApiRecordToTransaction(fromStatementTransaction(liveRow)) : opened),
    [liveRow, opened],
  );
  const openSource = liveRow ? documentHrefOf(liveRow) : null;

  return (
    <div className="seneca-all-tx">
      <header className="seneca-all-tx__header">
        <TransactionsPageTitle page="all" span={spanOf(period, payPeriod)} extras={[]} />
      </header>

      <OverviewPies
        loading={overview.isPending}
        overview={overview.data}
        formatAmount={formatAmount}
        filtered={hasFilters(shownFilters)}
      />
      <div
        className="seneca-all-tx__scope"
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}
      >
        {period.kind === 'all' ? (
          <button type="button" className="seneca-all-tx__text-link" onClick={() => goTo({})}>
            {t.showByMonth}
          </button>
        ) : (
          <button
            type="button"
            className="seneca-all-tx__text-link"
            onClick={() => goTo({ all: true })}
          >
            {t.showEverything}
          </button>
        )}
        <PaymentTypeFilter value={filters.paymentType} onChange={setPaymentType} />
      </div>
      <TransactionFiltersBar
        filters={filters}
        categories={categoriesQuery.data ?? []}
        onChange={setFilters}
      />

      <div className="seneca-all-tx__body">
        <section className="seneca-all-tx__card seneca-all-tx__list">
          <div className="seneca-all-tx__list-head">
            <h2 className="seneca-all-tx__card-title">
              {summarize(
                { all: t.allTransactions.value, some: t.transactions.value },
                spanOf(shownPeriod, payPeriod),
                [],
              )}
            </h2>
            <Button
              variant="outline"
              onClick={() => router.push('/statements/submit?openExpenseDrawer=manual')}
            >
              <Plus size={18} aria-hidden />
              {t.createTransaction}
            </Button>
          </div>
          {hasFilters(shownFilters) ? (
            <FilterTotals period={shownPeriod} filters={shownFilters} />
          ) : null}
          {list.isError ? (
            <LoadError>{t.loadFailed}</LoadError>
          ) : !list.isPending && rows.length === 0 ? (
            <p className="seneca-all-tx__state seneca-all-tx__muted">
              {hasFilters(shownFilters) ? tFilters.noMatches : t.empty}
            </p>
          ) : (
            <AllTransactionsTable
              loading={list.isPending}
              rows={rows}
              categories={categoriesQuery.data ?? []}
              budgetByCategory={budgetByCategory}
              selected={selected}
              onToggle={toggle}
              onToggleAll={checked => setSelected(new Set(checked ? rows.map(row => row.id) : []))}
              onSetCategory={(ids, categoryId) => {
                void setCategory(ids, categoryId).then(done => done && setSelected(new Set()));
              }}
              onBulkDone={() => setSelected(new Set())}
              onSetExcluded={(ids, excluded) => {
                void setExcluded(ids, excluded).then(done => done && setSelected(new Set()));
              }}
              onOpen={openRow}
            />
          )}
          {totalPages > 1 ? (
            <AppPagination
              className="seneca-all-tx__pagination"
              page={page}
              total={totalPages}
              onChange={next => setPaging({ periodKey, page: next })}
            />
          ) : null}
        </section>

        <MonthsColumn
          loading={overview.isPending}
          months={overview.data?.months ?? []}
          selected={period.kind === 'month' ? period.month : null}
          onSelect={month => goTo({ month })}
        />
      </div>

      <DetailsDrawer
        open={drawerOpen}
        transaction={open}
        categories={categoriesQuery.data ?? []}
        onClose={closeDrawer}
        onUpdateCategory={async (txId, categoryId) => {
          await setCategory([txId], categoryId);
        }}
        onSplitDone={closeDrawer}
        source={openSource ? { href: openSource, name: t.openDocument.value } : undefined}
        onChanged={closeDrawer}
      />
    </div>
  );
}
