import { Injectable } from '@nestjs/common';
import { appDefaultCurrency } from '../../common/utils/currency.util';
import { roundToScale } from '../../common/utils/money.util';
import {
  CustomTableColumn,
  CustomTableColumnType,
} from '../../entities/custom-table-column.entity';
import {
  addAmount,
  type CurrencyAmounts,
  CurrencyConverter,
  normalizeCurrencyCode,
} from '../exchange-rates/currency-converter';
import { todayFor } from '../exchange-rates/day-converter';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { WorkspaceCurrencyService } from '../workspaces/workspace-currency.service';
import { CustomTablesService } from './custom-tables.service';
import {
  convertedFormulaKeys,
  formulaColumnsIn,
  moneyKeysOf,
  readConversionStamp,
  rowCurrencyOf,
} from './helpers/money-totals';

export interface CustomTableMoneyTotal {
  /** The money column that was summed; null when the table has none. */
  column: string | null;
  currency: string;
  total: number | null;
  /** Currencies left out of the total for want of a rate, sorted. */
  missingRates: string[];
  /** Formula columns whose cells add money of several currencies up, at today's rate (#648). */
  convertedColumns?: string[];
  /** The currency those cells are in: the one the last recalc converted them into. */
  convertedCurrency?: string;
  /** The day of the rate those cells were converted at (`YYYY-MM-DD`). */
  convertedDate?: string;
}

const sourceField = (column: CustomTableColumn): unknown =>
  (column.config?.source as { field?: unknown } | undefined)?.field;

/**
 * One figure for the whole table, like an account balance: the first money
 * column summed over every row, in the workspace currency.
 *
 * Rows of one table can be in different currencies (a transactions table
 * keeps each row's code in its Currency column), so the column is summed per
 * code and converted at today's rate. A code without a rate is listed in
 * `missingRates` rather than counted 1:1.
 */
@Injectable()
export class CustomTableMoneyTotalService {
  constructor(
    private readonly customTablesService: CustomTablesService,
    private readonly exchangeRates: ExchangeRatesService,
    private readonly workspaceCurrency: WorkspaceCurrencyService,
  ) {}

  async getTotal(workspaceId: string, tableId: string): Promise<CustomTableMoneyTotal> {
    const table = await this.customTablesService.getTable(workspaceId, tableId);
    const target = normalizeCurrencyCode(
      (await this.workspaceCurrency.resolve(workspaceId)) ?? appDefaultCurrency(),
    );
    const money = table.columns.find(c => c.type === CustomTableColumnType.CURRENCY);
    if (!money) {
      return { column: null, currency: target, total: null, missingRates: [] };
    }
    const columnCurrency =
      normalizeCurrencyCode(
        typeof money.config?.currency === 'string' ? money.config.currency : '',
      ) || target;
    const codes = table.columns.find(
      c => c.type === CustomTableColumnType.TEXT && sourceField(c) === 'currency',
    );

    const amounts: CurrencyAmounts = new Map();
    const sum = { col: money.key, fn: 'sum' as const };
    if (codes) {
      const { items } = await this.customTablesService.groupRows(workspaceId, tableId, {
        groupBy: codes.key,
        aggs: [sum],
        limit: 1000,
      });
      for (const group of items) {
        // A row without a code is in the column's own currency.
        const currency = normalizeCurrencyCode(group.key) || columnCurrency;
        addAmount(amounts, currency, Number(group.aggregates[0]?.value ?? 0) || 0);
      }
    } else {
      const { items } = await this.customTablesService.aggregateRows(workspaceId, tableId, {
        aggs: [sum],
      });
      addAmount(amounts, columnCurrency, Number(items[0]?.value ?? 0) || 0);
    }

    const today = await todayFor(this.exchangeRates, workspaceId);
    const converter = await CurrencyConverter.load(
      this.exchangeRates,
      target,
      [...amounts.keys()].map(currency => ({ currency, date: today })),
      workspaceId,
    );
    const total = converter.convertAll(amounts, today);
    return {
      column: money.key,
      currency: target,
      // No rate, no total: `missingRates` says which currency to rate.
      total: converter.missing.length > 0 ? null : roundToScale(total),
      missingRates: converter.missing,
      ...convertedCells(table.columns, table.viewSettings),
    };
  }
}

/**
 * The formula columns whose stored cells hold converted money, with the
 * currency and the day of the rate the last recalc converted them at: the
 * label follows the stored value, never claiming today's rate for an older one.
 */
function convertedCells(
  columns: CustomTableColumn[],
  viewSettings: unknown,
): { convertedColumns?: string[]; convertedCurrency?: string; convertedDate?: string } {
  const stamp = readConversionStamp(viewSettings);
  const rowCurrency = rowCurrencyOf(columns);
  if (!(stamp?.mixed && stamp.currency && stamp.date && rowCurrency)) return {};
  const formulas = formulaColumnsIn(columns);
  const convertedColumns = convertedFormulaKeys(formulas, moneyKeysOf(rowCurrency, formulas));
  return convertedColumns.length
    ? { convertedColumns, convertedCurrency: stamp.currency, convertedDate: stamp.date }
    : {};
}
