'use client';

import Link from 'next/link';
import { Pencil, X } from '@/app/components/icons';
import { fillTemplateNodes, PrivateAmount } from '@/app/components/ui/private-amount';
import { useIntlayer, useLocale } from '@/app/i18n';
import type { Habit } from '@/app/lib/contracts';
import { formatMoney } from '@/app/lib/format-money';
import { iconComponentFor } from '@/app/lib/icons/icon-component';
import { iconName } from '@/app/lib/icons/icon-value';
import { HabitMonths } from './HabitMonths';

/**
 * One habit: this month against an average month, how long since the last
 * purchase, twelve months of bars, and the places it marks by itself. Calm on
 * purpose: no red, no verdict, the figures speak.
 */
export function HabitCard({
  habit,
  onEdit,
  onForget,
}: {
  habit: Habit;
  onEdit: () => void;
  onForget: (payee: { id: string; name: string }) => void;
}) {
  const t = useIntlayer('habitsPage');
  const { locale } = useLocale();
  const money = (amount: number) => formatMoney(amount, habit.currency, locale);
  const Icon = iconComponentFor(iconName(habit.icon) ?? 'tag');
  const since =
    habit.daysSince === null
      ? t.never.value
      : habit.daysSince === 0
        ? t.today.value
        : t.daysWithout.value.replace('{count}', String(habit.daysSince));

  return (
    <article className="seneca-habit" aria-labelledby={`habit-${habit.id}`}>
      <header className="seneca-habit__head">
        <span className="seneca-habit__icon" aria-hidden="true">
          <Icon size={20} />
        </span>
        <h3 id={`habit-${habit.id}`} className="seneca-habit__name">
          <Link href={`/tags/${habit.id}`}>{habit.name}</Link>
        </h3>
        <button
          type="button"
          className="seneca-habit__edit"
          onClick={onEdit}
          aria-label={`${t.edit.value}: ${habit.name}`}
        >
          <Pencil size={16} aria-hidden />
        </button>
      </header>

      <div className="seneca-habit__figures">
        <span className="seneca-habit__label">{t.thisMonth}</span>
        <strong className="seneca-habit__amount">
          <PrivateAmount>{habit.thisMonth === null ? '—' : money(habit.thisMonth)}</PrivateAmount>
        </strong>
        <span className="seneca-habit__muted">
          {fillTemplateNodes(t.average.value, {
            amount: habit.averageMonth === null ? '—' : money(habit.averageMonth),
          })}
        </span>
      </div>
      <p className="seneca-habit__since">{since}</p>
      <HabitMonths months={habit.months} label={habit.name} format={money} />

      <div className="seneca-habit__payees">
        <span className="seneca-habit__label">{t.payeesLabel}</span>
        {habit.payees.length === 0 ? (
          <span className="seneca-habit__muted">{t.noPayees}</span>
        ) : (
          <ul>
            {habit.payees.map(payee => (
              <li key={payee.id} className="seneca-habit__payee">
                {payee.name}
                <button
                  type="button"
                  onClick={() => onForget(payee)}
                  aria-label={t.forget.value.replace('{name}', payee.name)}
                  title={t.forget.value.replace('{name}', payee.name)}
                >
                  <X size={12} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </article>
  );
}
