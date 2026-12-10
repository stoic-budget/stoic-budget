import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, type SelectQueryBuilder } from 'typeorm';
import { todayInZone } from '../../common/utils/workspace-time-zone.util';
import { CustomTable } from '../../entities/custom-table.entity';
import { CustomTableColumn } from '../../entities/custom-table-column.entity';
import type { CustomTableRow } from '../../entities/custom-table-row.entity';
import { todayFor } from '../exchange-rates/day-converter';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { rateOrNull } from '../exchange-rates/rate-lookup';
import { WorkspaceCurrencyService } from '../workspaces/workspace-currency.service';
import type { CustomTableAggregateResult } from './dto/list-custom-table-rows.dto';
import {
  buildTableMoney,
  type ConversionStamp,
  columnCurrencyOf,
  combinePartials,
  convertedFormulaKeys,
  formulaColumnsIn,
  type MoneyPartial,
  mixesCurrencies,
  moneyKeysOf,
  partialOf,
  readConversionStamp,
  rowCodeOf,
  rowCurrencyOf,
  selectMoneyPartials,
  type TableMoney,
  type TodayRates,
} from './helpers/money-totals';
import { currencyCodesSelection, markMixedCurrencies } from './helpers/row-query';

type RawRow = Record<string, unknown>;
type GroupItem = { key: string | null; count: number; aggregates: CustomTableAggregateResult[] };

/**
 * Money totals of a table whose rows are in several currencies (#648),
 * converted at today's rate into the workspace currency; see
 * `helpers/money-totals.ts`. Column totals, group totals and formulas
 * (columns, summaries, export) all go through here.
 */
@Injectable()
export class CustomTableMixedMoneyService {
  constructor(
    @InjectRepository(CustomTable)
    private readonly tableRepository: Repository<CustomTable>,
    @InjectRepository(CustomTableColumn)
    private readonly columnRepository: Repository<CustomTableColumn>,
    private readonly exchangeRates: ExchangeRatesService,
    private readonly workspaceCurrency: WorkspaceCurrencyService,
  ) {}

  /** Today's rates from `codes` into the workspace currency. */
  async todayRates(workspaceId: string, codes: Iterable<string>): Promise<TodayRates> {
    const currency = await this.workspaceCurrency.resolve(workspaceId);
    const rates = new Map<string, number | null>();
    for (const code of codes) {
      if (rates.has(code)) continue;
      const known = /^[A-Z]{3}$/.test(code);
      rates.set(
        code,
        known ? await rateOrNull(this.exchangeRates, code, currency, workspaceId) : null,
      );
    }
    return { currency, rateOf: code => (code === currency ? 1 : (rates.get(code) ?? null)) };
  }

  /** The formula columns whose stored cells hold converted money, if the table has a row currency. */
  convertedFormulas(columns: Array<Pick<CustomTableColumn, 'key' | 'type' | 'config'>>): string[] {
    const rowCurrency = rowCurrencyOf(columns);
    if (!rowCurrency) return [];
    const formulas = formulaColumnsIn(columns);
    return convertedFormulaKeys(formulas, moneyKeysOf(rowCurrency, formulas));
  }

  /**
   * The stamp a recalc leaves for what the table's converted formula cells
   * are in; null when the table has none to convert.
   */
  stampFor(columns: CustomTableColumn[], money: TableMoney | null): ConversionStamp | null {
    if (!this.convertedFormulas(columns).length) return null;
    return money
      ? { mixed: true, currency: money.currency, date: money.convertedOn ?? todayInZone('UTC') }
      : { mixed: false };
  }

  /**
   * Whether the stored converted formula cells are out of date: another day's
   * rate, another workspace currency, or no stamp at all (#648). Null for a
   * table that has no such cells; a table in one currency never goes stale.
   */
  async conversionStale(tableId: string): Promise<{ stale: boolean; workspaceId: string } | null> {
    const columns = await this.columnRepository.find({
      where: { tableId },
      select: { key: true, type: true, config: true },
    });
    if (!this.convertedFormulas(columns).length) return null;
    const table = await this.tableRepository.findOne({
      where: { id: tableId },
      select: { id: true, workspaceId: true, viewSettings: true },
    });
    if (!table) return null;
    const stamp = readConversionStamp(table.viewSettings);
    if (stamp && !stamp.mixed) return { stale: false, workspaceId: table.workspaceId };
    const currency = await this.workspaceCurrency.resolve(table.workspaceId);
    const fresh =
      stamp?.currency === currency &&
      stamp.date === (await todayFor(this.exchangeRates, table.workspaceId));
    return { stale: !fresh, workspaceId: table.workspaceId };
  }

  /** For the formula evaluator: how its money converts, or null for a one-currency table. */
  async forRows(
    tableId: string,
    columns: CustomTableColumn[],
    formulaColumns: Array<{ key: string; expression: string }>,
    rows: RawRow[],
  ): Promise<TableMoney | null> {
    const rowCurrency = rowCurrencyOf(columns);
    // One currency: nothing to convert, and no rate to look up.
    if (!(rowCurrency && mixesCurrencies(rows, rowCurrency.codeKey))) return null;
    const table = await this.tableRepository.findOne({
      where: { id: tableId },
      select: { id: true, workspaceId: true },
    });
    if (!table) return null;
    const workspace = await this.workspaceCurrency.resolve(table.workspaceId);
    const keys = moneyKeysOf(rowCurrency, formulaColumns);
    const currencyOf = (key: string) => columnCurrencyOf(columns, key, workspace);
    const codes = new Set([
      ...rows.map(row => rowCodeOf(row, rowCurrency.codeKey)).filter(Boolean),
      ...[...rowCurrency.money].map(currencyOf),
    ]);
    const rates = await this.todayRates(table.workspaceId, codes);
    const money = buildTableMoney(rowCurrency.codeKey, keys, rates, currencyOf);
    // Set, not spread: `missing` is a live getter.
    money.convertedOn = await todayFor(this.exchangeRates, table.workspaceId);
    return money;
  }

  /**
   * One query's worth of column or group totals: the selections to add to
   * it, and the step that turns its money totals over several currencies
   * into converted ones. `scope` is a fresh query of the same rows.
   */
  async totals(
    workspaceId: string,
    tableId: string,
    scope: () => Promise<SelectQueryBuilder<CustomTableRow>>,
    groupBy?: string,
  ) {
    const columns = await this.columnRepository.find({
      where: { tableId },
      select: { key: true, type: true, config: true },
    });
    // Formula columns of a money shape row by row are in the row's currency too.
    const base = rowCurrencyOf(columns);
    const moneyKeys = base
      ? moneyKeysOf(base, formulaColumnsIn(columns))
      : new Map<string, string>();
    const rowCurrency = base && { ...base, money: new Set(moneyKeys.keys()) };
    // A row without a code is in its money column's own currency, as the evaluator counts it.
    const fallbackOf = (col: string, workspace: string) =>
      columnCurrencyOf(columns, moneyKeys.get(col) ?? col, workspace);
    const convertMixed = async (marked: CustomTableAggregateResult[][], keys: string[]) => {
      const money = [
        ...new Set(
          marked
            .flat()
            .filter(item => item.mixedCurrencies)
            .map(item => item.col),
        ),
      ];
      if (!(rowCurrency && money.length)) return marked;
      const raws = (await selectMoneyPartials(
        await scope(),
        rowCurrency.codeKey,
        money,
        groupBy,
      ).getRawMany()) as RawRow[];
      const workspace = await this.workspaceCurrency.resolve(workspaceId);
      const rates = await this.todayRates(workspaceId, [
        ...raws.map(raw => String(raw.mm_code ?? '')),
        ...money.map(col => fallbackOf(col, workspace)),
      ]);
      // The day travels with the total: these answers are cached, and a cached one looks no rate up.
      const today = await todayFor(this.exchangeRates, workspaceId);
      return marked.map((items, index) =>
        items.map(item => {
          if (!item.mixedCurrencies || item.fn === 'count') return item;
          const partials: MoneyPartial[] = raws
            .filter(raw => !groupBy || groupKeyOf(raw.mm_group) === keys[index])
            .map(raw => partialOf(raw, money.indexOf(item.col)));
          const rateOf = (code: string) => rates.rateOf(code || fallbackOf(item.col, workspace));
          const { value, missing } = combinePartials(item.fn, partials, rateOf);
          return withConversion(item, value, rates.currency, missing, today);
        }),
      );
    };
    return {
      selections: (query: SelectQueryBuilder<CustomTableRow>) =>
        currencyCodesSelection(query, rowCurrency),
      /** The column totals of one scope. */
      flat: async (items: CustomTableAggregateResult[], raw: RawRow | undefined) =>
        (await convertMixed([markMixedCurrencies(items, raw, rowCurrency)], ['']))[0],
      /** The totals of each group, keyed as `groupRows` keys them. */
      grouped: async (groups: GroupItem[], raws: RawRow[]) => {
        const marked = groups.map((group, index) =>
          markMixedCurrencies(group.aggregates, raws[index], rowCurrency),
        );
        const converted = await convertMixed(
          marked,
          groups.map(group => groupKeyOf(group.key)),
        );
        return groups.map((group, index) => ({ ...group, aggregates: converted[index] }));
      },
    };
  }
}

const groupKeyOf = (key: unknown): string =>
  key === null || key === undefined ? '\u0000' : String(key);

/** A converted total, in `currency` at today's rate; still "several currencies" without any rate. */
function withConversion(
  item: CustomTableAggregateResult,
  value: number | null,
  currency: string,
  missing: string[],
  today: string,
): CustomTableAggregateResult {
  const named = missing.length
    ? { missingRates: missing, missing: missing.map(code => ({ currency: code, firstDay: today })) }
    : {};
  if (value === null) return { ...item, ...named };
  const { mixedCurrencies: _mixed, ...rest } = item;
  return { ...rest, value, currency, convertedAtTodayRate: true, ...named };
}
