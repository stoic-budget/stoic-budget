import { isSourceFieldWritable } from '@/app/lib/contracts/custom-tables/source-fields';
import { formatStoredDate } from '@/app/lib/user-format-store';
import { formatCellNumber } from '../../utils/numberFormat';
import { findOption, normalizeSelectOptions } from '../../utils/selectOptions';
import type {
  CustomTableCellValue,
  CustomTableColumn,
  CustomTableGridRow,
  SelectOptionDef,
} from '../../utils/types';

export const EMPTY_CELL = '—';

const asNumber = (value: CustomTableCellValue): number | null =>
  typeof value === 'number'
    ? value
    : typeof value === 'string' && value.trim()
      ? Number(value)
      : null;

/** The currency a formula column's cells were converted to (#648), see `withConvertedFormulas`. */
const convertedCurrencyOf = (column: CustomTableColumn): string | undefined =>
  column.type === 'formula' && typeof column.config?.convertedCurrency === 'string'
    ? column.config.convertedCurrency
    : undefined;

/**
 * The formula columns whose cells add money of several currencies up, marked
 * with the currency the last recalc converted them into and the day of that
 * rate (#648): they show "≈ €…" and "at the rate of <day>", so an older value
 * is never read as today's. `rateOf` is the "at the rate of {{date}}" label.
 */
export function withConvertedFormulas(
  columns: CustomTableColumn[],
  moneyTotal:
    | { convertedColumns?: readonly string[]; convertedCurrency?: string; convertedDate?: string }
    | null
    | undefined,
  rateOf: string,
): CustomTableColumn[] {
  const converted = moneyTotal?.convertedColumns;
  const currency = moneyTotal?.convertedCurrency;
  const day = moneyTotal?.convertedDate;
  if (!(currency && day && converted?.length)) return columns;
  const note = rateOf.replace('{{date}}', formatStoredDate(new Date(`${day}T00:00:00`)));
  return columns.map(column =>
    converted.includes(column.key)
      ? {
          ...column,
          config: { ...(column.config ?? {}), convertedCurrency: currency, convertedNote: note },
        }
      : column,
  );
}

export function numberFormatFor(column: CustomTableColumn, fallbackCurrency: string) {
  const config = column.config ?? {};
  return {
    currency:
      column.type === 'currency'
        ? typeof config.currency === 'string'
          ? config.currency
          : fallbackCurrency
        : convertedCurrencyOf(column),
    precision: typeof config.precision === 'number' ? config.precision : undefined,
    format: config.format === 'percent' ? ('percent' as const) : ('plain' as const),
  };
}

const sourceOf = (column: CustomTableColumn) =>
  column.config?.source as { field?: unknown } | undefined;

/**
 * The key of the text column holding each row's currency code (a table made
 * from transactions), read as the header total reads it.
 */
export function rowCurrencyKey(columns: CustomTableColumn[]): string | undefined {
  return columns.find(column => column.type === 'text' && sourceOf(column)?.field === 'currency')
    ?.key;
}

/**
 * A money column as one row shows it: in that row's own currency when the
 * table keeps a code per row (#648), not the code the column took from the
 * first row. Any other column, or a row without a valid code, is unchanged.
 */
export function inRowCurrency(
  column: CustomTableColumn,
  row: CustomTableGridRow,
  currencyKey: string | undefined,
): CustomTableColumn {
  // Only money the source filled, which is in the row's currency: a currency
  // column the user added keeps the code they chose for it.
  if (column.type !== 'currency' || !currencyKey || !sourceOf(column)) {
    return column;
  }
  const code = row.data?.[currencyKey];
  if (typeof code !== 'string' || !/^[A-Za-z]{3}$/.test(code.trim())) {
    return column;
  }
  return { ...column, config: { ...(column.config ?? {}), currency: code.trim().toUpperCase() } };
}

export function selectedOptions(
  column: CustomTableColumn,
  value: CustomTableCellValue,
): SelectOptionDef[] {
  const values = Array.isArray(value) ? value : typeof value === 'string' && value ? [value] : [];
  const options = normalizeSelectOptions(column.config);
  return values.map(v => findOption(options, v) ?? { value: v });
}

/** Plain-text rendering of a cell, used for read-only display and titles. */
/**
 * A cell whose text does not fit the column (an import kept it as is, or the
 * column changed type later) shows that text rather than a dash: hiding it
 * would make the value impossible to fix from the grid.
 */
export function formatCellText(
  column: CustomTableColumn,
  row: CustomTableGridRow,
  fallbackCurrency: string,
  booleanLabels: { yes: string; no: string },
): string {
  const formatted = formatTypedCellText(column, row, fallbackCurrency, booleanLabels);
  const value = row.data?.[column.key];
  if (formatted === EMPTY_CELL && typeof value === 'string' && value.trim()) {
    return value;
  }
  return formatted;
}

function formatTypedCellText(
  column: CustomTableColumn,
  row: CustomTableGridRow,
  fallbackCurrency: string,
  booleanLabels: { yes: string; no: string },
): string {
  const value = row.data?.[column.key] ?? null;
  const type = column.type === 'formula' ? formulaResultType(column) : column.type;
  switch (type) {
    case 'number':
    case 'currency': {
      const n = asNumber(value);
      if (n === null || Number.isNaN(n)) return EMPTY_CELL;
      // A typographic minus, not a hyphen: the same width as the plus.
      const text = formatCellNumber(n, numberFormatFor(column, fallbackCurrency)).replace('-', '−');
      const note = column.config?.convertedNote;
      if (!convertedCurrencyOf(column)) return text;
      return typeof note === 'string' ? `≈ ${text} · ${note}` : `≈ ${text}`;
    }
    case 'date':
      return typeof value === 'string' && value && !Number.isNaN(new Date(value).getTime())
        ? formatStoredDate(new Date(value))
        : EMPTY_CELL;
    case 'boolean':
      return value === true ? booleanLabels.yes : value === false ? booleanLabels.no : EMPTY_CELL;
    case 'text':
      return typeof value === 'string' && value ? value : EMPTY_CELL;
    case 'select':
    case 'multi_select':
      return (
        selectedOptions(column, value)
          .map(o => o.label ?? o.value)
          .join(', ') || EMPTY_CELL
      );
    case 'relation':
      return (
        row.relationLabels?.[column.key] ??
        (typeof value === 'string' && value ? value : EMPTY_CELL)
      );
    default:
      return value === null || value === undefined || value === '' ? EMPTY_CELL : String(value);
  }
}

const formulaResultType = (column: CustomTableColumn): 'number' | 'text' | 'boolean' | 'date' => {
  const declared = column.config?.resultType;
  return declared === 'text' || declared === 'boolean' || declared === 'date' ? declared : 'number';
};

export const isNumericColumn = (column: CustomTableColumn): boolean =>
  column.type === 'number' ||
  column.type === 'currency' ||
  (column.type === 'formula' && formulaResultType(column) === 'number');

export const isEditableColumn = (column: CustomTableColumn): boolean =>
  column.type !== 'formula' && column.type !== 'relation' && column.type !== 'ai';

const sourceField = (column: CustomTableColumn): unknown =>
  (column.config?.source as { field?: unknown } | undefined)?.field;

/**
 * A text column holding ISO currency codes. Tables filled from Seneca data tag
 * it on creation (`config.source.field`, set by the backend for app and
 * data-entry sources), so it gets the app's currency drawer instead of free text.
 */
export const isCurrencyCodeColumn = (column: CustomTableColumn): boolean =>
  column.type === 'text' && sourceField(column) === 'currency';

/** A text column holding category names, tagged the same way; it gets the category drawer. */
export const isCategoryColumn = (column: CustomTableColumn): boolean =>
  column.type === 'text' && sourceField(column) === 'category';

/** A text column holding tag names ("A, B"), tagged the same way; it gets the tag drawer. */
export const isTagsColumn = (column: CustomTableColumn): boolean =>
  column.type === 'text' && sourceField(column) === 'tags';

/**
 * A cell that shows an app record field the app keeps itself (a statement's
 * file name, an invoice total): the table can't change it. Only on rows that
 * came from a record — rows added by hand are plain table cells.
 */
export const isReadOnlySourceCell = (
  column: CustomTableColumn,
  row: CustomTableGridRow,
  sourceKind: string | null | undefined,
): boolean => {
  const field = sourceField(column);
  const source = column.config?.source as { kind?: unknown } | undefined;
  return (
    Boolean(sourceKind && row.sourceKey) &&
    source?.kind === 'app_field' &&
    typeof field === 'string' &&
    !isSourceFieldWritable(sourceKind as string, field)
  );
};
