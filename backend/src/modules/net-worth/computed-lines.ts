import type { MissingRate } from '../../contracts';
import {
  type BalanceService,
  CASH_ACCOUNT_CODE,
  DEBTS_ACCOUNT_CODE,
} from '../balance/balance.service';
import { NET_WORTH_SCOPE } from '../balance/balance-cash-series';
import type { LeftOutDays } from '../balance/balance-wallet-series';
import type { CurrencyAmounts, CurrencyConverter } from '../exchange-rates/currency-converter';
import { missingFromDays } from '../exchange-rates/missing-days';

/** Per balance line code, its amounts at each date: the lines kept up from the books rather than from snapshots. */
export type ComputedLines = Map<string, Map<string, CurrencyAmounts>>;

/**
 * Not a sheet line: the part of the account debts owed on credit cards, so a
 * summary can show cards apart from loans. No leaf carries this code, so it
 * never counts twice.
 */
export const CARD_DEBTS_CODE = `${DEBTS_ACCOUNT_CODE}:credit_card`;

/**
 * Cash and the debts of cards and loans at each of `dates`, from the accounts
 * that count in net worth. An account set not to count is left out of every
 * date, not only from the day it was switched off: nothing about it is
 * stored per day, so the whole curve follows the setting and does not jump.
 *
 * `unratedFrom` names, per line, the day from which it is unknown: a row left
 * out for want of a rate is missing from the balance of every later day too.
 * `missing` names what each line left out, so a line off the page names nothing.
 */
export async function loadComputedLines(
  balanceService: BalanceService,
  workspaceId: string,
  dates: string[],
): Promise<{
  lines: ComputedLines;
  missing: Map<string, MissingRate[]>;
  unratedFrom: Map<string, string>;
}> {
  const cashMissing: LeftOutDays = new Map();
  const debtsMissing: LeftOutDays = new Map();
  const [cash, debts] = await Promise.all([
    balanceService.getCashSeries(workspaceId, dates, NET_WORTH_SCOPE, cashMissing),
    balanceService.getDebtSeries(workspaceId, dates, NET_WORTH_SCOPE, debtsMissing),
  ]);
  const lines: ComputedLines = new Map([
    [CASH_ACCOUNT_CODE, cash],
    [DEBTS_ACCOUNT_CODE, debts.total],
    [CARD_DEBTS_CODE, debts.cards],
  ]);
  const unratedFrom = new Map<string, string>();
  for (const [code, left] of [
    [CASH_ACCOUNT_CODE, cashMissing],
    [DEBTS_ACCOUNT_CODE, debtsMissing],
    [CARD_DEBTS_CODE, debtsMissing],
  ] as const) {
    const first = [...left.values()].sort()[0];
    if (first) unratedFrom.set(code, first);
  }
  const missing = new Map([
    [CASH_ACCOUNT_CODE, missingFromDays(cashMissing)],
    [DEBTS_ACCOUNT_CODE, missingFromDays(debtsMissing)],
  ]);
  return { lines, missing, unratedFrom };
}

/** Every currency the computed lines hold on any date. */
export function computedCurrencyCodes(lines: ComputedLines): string[] {
  return [...lines.values()].flatMap(series =>
    [...series.values()].flatMap(amounts => [...amounts.keys()]),
  );
}

/** A computed line's value on `date`: undefined when `code` is not one, null without a rate. */
export function computedValue(
  lines: ComputedLines,
  converter: CurrencyConverter,
  code: string,
  date: string,
): number | null | undefined {
  const series = lines.get(code);
  return series ? converter.convertAllOrNull(series.get(date) ?? new Map(), date) : undefined;
}
