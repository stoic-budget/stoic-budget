'use client';

import Skeleton from '@mui/material/Skeleton';
import TextField from '@mui/material/TextField';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { SetRateLink } from '@/app/(main)/dashboard/components/MissingRatesBanner';
import { resolveLocale } from '@/app/(main)/dashboard/helpers/dashboard-helpers';
import { usePayeeDuplicates, usePayeesOverview } from '@/app/components/payees/usePayees';
import { Button } from '@/app/components/ui/button';
import { LoadError } from '@/app/components/ui/load-error';
import { PageTitle } from '@/app/components/ui/page-title';
import { AppPagination } from '@/app/components/ui/pagination';
import { fillTemplateNodes } from '@/app/components/ui/private-amount';
import { TextTabs } from '@/app/components/ui/text-tabs';
import { usePayPeriods } from '@/app/hooks/usePayPeriods';
import { useIntlayer, useLocale } from '@/app/i18n';
import { formatPeriodRange, periodBounds } from '@/app/lib/contracts/workspaces/pay-period';
import { formatMoney } from '@/app/lib/format-money';
import { periodFromParams } from '../../transactions/all-transactions';
import { MonthsColumn } from '../../transactions/components/MonthsColumn';
import { DuplicatesDrawer } from './DuplicatesDrawer';
import { PayeesTable } from './PayeesTable';

const PAGE_SIZE = 50;

type Direction = 'expense' | 'income';

/**
 * Who was paid, and who paid us, in a month or ever: the Firefly III expense
 * and revenue accounts, on the layout of All transactions (the table, the
 * months beside it, `?month=` / `?all=1` in the address).
 */
export function PayeesView(): React.JSX.Element {
  const t = useIntlayer('payeesPage');
  const owed = useIntlayer('owedToMe');
  const { locale } = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { context: payPeriod } = usePayPeriods();
  const period = periodFromParams(searchParams, payPeriod);
  const direction: Direction = searchParams.get('direction') === 'income' ? 'income' : 'expense';
  const [search, setSearch] = useState('');
  const [duplicatesOpen, setDuplicatesOpen] = useState(false);

  // The page belongs to one period, direction and search; changing any starts afresh.
  const viewKey = `${period.kind === 'all' ? 'all' : period.month}:${direction}:${search}`;
  const [paging, setPaging] = useState({ viewKey, page: 1 });
  const page = paging.viewKey === viewKey ? paging.page : 1;

  const overview = usePayeesOverview({
    month: period.kind === 'month' ? period.month : undefined,
    direction,
    search,
    page,
    limit: PAGE_SIZE,
  });
  const duplicates = usePayeeDuplicates();
  const data = overview.data;
  const totalPages = Math.max(1, Math.ceil((data?.totalPayees ?? 0) / PAGE_SIZE));
  // They close the list, so they are on the last page only, and not under the page before's rows.
  const closing = page >= totalPages && !overview.isPlaceholderData;
  const withoutPayee = closing ? data?.withoutPayee : null;
  const othersPrivate = closing ? data?.othersPrivate : null;
  // A workspace month that starts on another day is named by its days, as on All transactions.
  const periodName =
    period.kind === 'all'
      ? t.allTime.value
      : payPeriod
        ? formatPeriodRange(periodBounds(payPeriod, period.month), resolveLocale(locale))
        : new Intl.DateTimeFormat(locale, {
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC',
          }).format(new Date(`${period.month}-01T00:00:00Z`));

  const goTo = (next: { month?: string; all?: boolean; direction?: Direction }) => {
    const params = new URLSearchParams(searchParams.toString());
    if (next.direction) {
      params.set('direction', next.direction);
    } else {
      params.delete('month');
      params.delete('all');
      if (next.all) {
        params.set('all', '1');
      } else if (next.month) {
        params.set('month', next.month);
      }
    }
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  const groups = duplicates.data ?? [];

  return (
    <div className="seneca-all-tx">
      <header className="seneca-all-tx__header">
        <PageTitle
          path="/statements/payees"
          summary={`${direction === 'income' ? t.receivedTab.value : t.spentTab.value} · ${periodName}`}
        />
      </header>

      <div className="seneca-payees__toolbar">
        <TextTabs
          value={direction}
          onChange={value => goTo({ direction: value })}
          ariaLabel={t.directionLabel.value}
          options={[
            { value: 'expense', label: t.spentTab },
            { value: 'income', label: t.receivedTab },
          ]}
        />
        <TextField
          size="small"
          value={search}
          placeholder={t.searchPlaceholder.value}
          onChange={event => setSearch(event.target.value)}
          slotProps={{ htmlInput: { 'aria-label': t.searchPlaceholder.value } }}
          sx={{ minWidth: 220 }}
        />
        <Link href="/statements/payees/owed" className="seneca-all-tx__text-link">
          {owed.title}
        </Link>
      </div>

      {groups.length > 0 && (
        <div className="seneca-payees__notice">
          <span>{t.duplicatesTitle.value.replace('{{count}}', String(groups.length))}</span>
          <Button variant="ghost" onClick={() => setDuplicatesOpen(true)}>
            {t.duplicatesAction}
          </Button>
        </div>
      )}

      <div className="seneca-all-tx__scope">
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
      </div>

      <div className="seneca-all-tx__body">
        <section className="seneca-all-tx__card seneca-all-tx__list">
          <div className="seneca-all-tx__list-head">
            <h2 className="seneca-all-tx__card-title">{periodName}</h2>
            {!data && overview.isPending && <Skeleton variant="text" width={180} />}
            {data && (
              <span className="seneca-all-tx__muted">
                {fillTemplateNodes(t.total.value, {
                  amount:
                    data.totalAmount === null
                      ? '—'
                      : formatMoney(data.totalAmount, data.currency, locale),
                })}
                {' · '}
                {t.payeeCount.value.replace('{{count}}', String(data.totalPayees))}
              </span>
            )}
          </div>
          {data && data.missingRates.length > 0 && (
            <p className="seneca-all-tx__state seneca-all-tx__muted">
              {t.unconvertedNote.value.replace('{{list}}', data.missingRates.join(', '))}{' '}
              <SetRateLink gaps={data.missing} />
            </p>
          )}
          {overview.isError ? (
            <LoadError>{t.loadFailed}</LoadError>
          ) : overview.isPending ? (
            <PayeesTable rows={null} currency="" />
          ) : (data?.rows.length ?? 0) === 0 &&
            !withoutPayee &&
            !othersPrivate &&
            !overview.isPlaceholderData ? (
            <p className="seneca-all-tx__state seneca-all-tx__muted">{t.empty}</p>
          ) : (
            <PayeesTable
              rows={data?.rows ?? []}
              currency={data?.currency ?? ''}
              withoutPayee={
                withoutPayee && {
                  ...withoutPayee,
                  href: `/statements/transactions?${period.kind === 'all' ? 'all=1' : `month=${period.month}`}&noPayee=1&side=${direction}`,
                }
              }
              othersPrivate={othersPrivate}
            />
          )}
          {totalPages > 1 ? (
            <AppPagination
              className="seneca-all-tx__pagination"
              page={page}
              total={totalPages}
              onChange={next => setPaging({ viewKey, page: next })}
            />
          ) : null}
        </section>

        <MonthsColumn
          loading={overview.isPending}
          months={data?.months ?? []}
          selected={period.kind === 'month' ? period.month : null}
          onSelect={month => goTo({ month })}
        />
      </div>

      <DuplicatesDrawer
        open={duplicatesOpen}
        groups={groups}
        onClose={() => setDuplicatesOpen(false)}
      />
    </div>
  );
}
