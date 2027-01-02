import { formatDecimal } from '../../common/utils/money.util';
import { neutralizeSpreadsheetFormulaCell } from '../../common/utils/spreadsheet-formula.util';
import type { ShownCategory } from './cash-flow-incomplete';
import { fillLabel, renderTemplateLabels } from './report-template.translations';

/** CSV of the comparison table, one row per category and subcategory; a part with no rate is a dash. */
export function cashFlowMapToCsv(
  map: {
    expense: { categories: ShownCategory[] };
    missingRates?: readonly string[];
    previousPeriod?: unknown;
  },
  currency: string,
  locale?: string,
): string {
  const missing = map.missingRates ?? [];
  // While a rate is missing no figure of the period before is given either.
  const withheldPrevious = missing.length > 0 && Boolean(map.previousPeriod);
  const lines = [
    ['category', 'subcategory', `amount_${currency}`, `previous_${currency}`, 'delta'].join(','),
  ];
  // Names are the workspace's own and imported text: a leading = + - @ must not
  // run as a formula when the file is opened, quoted or not.
  const cell = (value: string) =>
    `"${String(neutralizeSpreadsheetFormulaCell(value)).replace(/"/g, '""')}"`;
  const row = (category: string, sub: string, amount: number | null, previous: number | null) => {
    const unknown = withheldPrevious && previous === null;
    const delta = amount === null || previous === null ? null : amount - previous;
    return [
      cell(category),
      cell(sub),
      amount === null ? '—' : formatDecimal(amount, currency),
      previous === null ? (unknown ? '—' : '') : formatDecimal(previous, currency),
      delta === null ? (unknown || amount === null ? '—' : '') : formatDecimal(delta, currency),
    ].join(',');
  };
  for (const category of map.expense.categories) {
    lines.push(row(category.name, '', category.amount, category.previousAmount));
    for (const child of category.children) {
      lines.push(row(category.name, child.name, child.amount, child.previousAmount));
    }
  }
  if (missing.length > 0) {
    const note = fillLabel(renderTemplateLabels(locale).missingRateNote, {
      currencies: missing.join(', '),
      currency,
    });
    lines.push(cell(note));
  }
  // The BOM tells Excel the file is UTF-8, so Cyrillic or Hebrew category names read right.
  return `\uFEFF${lines.join('\n')}\n`;
}
