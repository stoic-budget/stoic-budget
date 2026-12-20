'use client';

import { useEffect, useState } from 'react';
import { useIntlayer } from '@/app/i18n';
import { apiQueryDecoded } from '@/app/lib/query-fn-schema';
import type { StatementCategoryNode } from '@/app/lib/statement-categories';
import { filterEnabledCategories } from '../StatementsListView.utils';

export type MoneyDirection = 'out' | 'in';

/**
 * Money out or in for manual entry. Money in may be a refund (a spending
 * category) or income (an income one), so the picker then lists both; the
 * income ones are fetched only once "Money in" is chosen.
 */
export function useMoneyDirection(
  open: boolean,
  spending: StatementCategoryNode[],
  created: StatementCategoryNode[],
) {
  const [direction, setDirection] = useState<MoneyDirection>('out');
  const text = useIntlayer('expenseDirection');
  const [income, setIncome] = useState<StatementCategoryNode[] | null>(null);
  // Fetched once, when money in is first chosen (the drawer is mounted per workspace page).
  useEffect(() => {
    if (direction !== 'in' || income !== null) return;
    const controller = new AbortController();
    apiQueryDecoded({
      url: '/categories',
      params: { type: 'income' },
      signal: controller.signal,
      contract: 'CategoryList',
    }).then(
      rows => setIncome(filterEnabledCategories(rows)),
      () => undefined,
    );
    return () => controller.abort();
  }, [direction, income]);
  // A drawer opened again starts with money out.
  useEffect(() => {
    if (!open) setDirection('out');
  }, [open]);

  const listed = [...spending, ...(direction === 'in' ? (income ?? []) : [])];
  const categories = [
    ...listed,
    ...created.filter(extra => !listed.some(category => category.id === extra.id)),
  ];
  return {
    direction,
    setDirection,
    categories,
    titleIn: direction === 'in' ? text.titleIn.value : null,
    /** The Create button's wording, with `{amount}`; null keeps the expense one. */
    createText: direction === 'in' ? text.createIn.value : null,
    /** What the server is told: only money in needs saying. */
    submit:
      <P extends object>(send: (payload: P & { direction?: 'in' }) => Promise<void>) =>
      (payload: P): Promise<void> =>
        send(direction === 'in' ? { ...payload, direction } : payload),
  };
}
