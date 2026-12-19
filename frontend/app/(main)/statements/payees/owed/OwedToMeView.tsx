'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useOwedList } from '@/app/components/owed/useOwedToMe';
import { Button } from '@/app/components/ui/button';
import { LoadError } from '@/app/components/ui/load-error';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { useIntlayer, useLocale } from '@/app/i18n';
import type { OwedItem } from '@/app/lib/contracts';
import { formatMoney } from '@/app/lib/format-money';
import { writeOffOwed } from '@/app/lib/owed-to-me-api';
import { queryKeys } from '@/app/lib/query-keys';

/** What is open, and of how much when part of it came back. */
const owedOf = (item: OwedItem, locale: string) =>
  item.open === item.amount
    ? formatMoney(item.open, item.currency, locale)
    : `${formatMoney(item.open, item.currency, locale)} / ${formatMoney(item.amount, item.currency, locale)}`;

/** Who still owes you for expenses paid on their behalf, oldest first, per person. */
export function OwedToMeView(): React.JSX.Element {
  const t = useIntlayer('owedToMe');
  const { locale } = useLocale();
  const workspaceId = useWorkspaceId();
  const queryClient = useQueryClient();
  const list = useOwedList();
  const writeOff = useMutation({
    mutationFn: writeOffOwed,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.owedToMe(workspaceId) }),
  });
  const people = list.data?.people ?? [];

  return (
    <div className="seneca-all-tx seneca-owed-page">
      <header className="seneca-all-tx__header">
        <div className="seneca-page-title">
          <h1 className="seneca-page-title__heading">{t.title.value}</h1>
        </div>
      </header>
      {list.isError ? (
        <LoadError>{t.failed.value}</LoadError>
      ) : list.isSuccess && people.length === 0 ? (
        <p className="seneca-all-tx__state seneca-all-tx__muted">{t.empty.value}</p>
      ) : (
        people.map(group => (
          <section key={`${group.person}|${group.currency}`} className="seneca-owed-page__person">
            <div className="seneca-owed-page__head">
              <span>{group.person}</span>
              <span>{formatMoney(group.open, group.currency, locale)}</span>
            </div>
            {group.items.map(item => (
              <div key={item.transactionId} className="seneca-owed-page__item">
                <span>
                  {`${item.date} · ${item.payee} · ${owedOf(item, locale)}`}
                </span>
                {item.canWriteOff && (
                  <Button
                    variant="ghost"
                    onClick={() => writeOff.mutate(item.transactionId)}
                    disabled={writeOff.isPending}
                  >
                    {t.writeOff.value}
                  </Button>
                )}
              </div>
            ))}
          </section>
        ))
      )}
      {people.length > 0 && <p className="seneca-all-tx__muted">{t.repaymentHint.value}</p>}
    </div>
  );
}
