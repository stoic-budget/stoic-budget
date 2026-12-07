import { formatDecimal } from '../../common/utils/money.util';
import type { CashFlowCategory } from './cash-flow-map.util';

/** CSV of the comparison table, one row per category and subcategory; a part with no rate has no amount. */
export function cashFlowMapToCsv(
  map: {
    expense: {
      categories: Array<
        Omit<CashFlowCategory, 'children'> & {
          incomplete?: boolean;
          children: Array<CashFlowCategory['children'][number] & { incomplete?: boolean }>;
        }
      >;
    };
  },
  currency: string,
): string {
  const lines = [
    ['category', 'subcategory', `amount_${currency}`, `previous_${currency}`, 'delta'].join(','),
  ];
  const cell = (value: string) => `"${value.replace(/"/g, '""')}"`;
  const row = (
    category: string,
    sub: string,
    amount: number,
    previous: number | null,
    incomplete = false,
  ) =>
    [
      cell(category),
      cell(sub),
      incomplete ? '' : formatDecimal(amount, currency),
      previous === null ? '' : formatDecimal(previous, currency),
      previous === null || incomplete ? '' : formatDecimal(amount - previous, currency),
    ].join(',');
  for (const category of map.expense.categories) {
    lines.push(
      row(category.name, '', category.amount, category.previousAmount, category.incomplete),
    );
    for (const child of category.children) {
      lines.push(
        row(category.name, child.name, child.amount, child.previousAmount, child.incomplete),
      );
    }
  }
  return `${lines.join('\n')}\n`;
}
