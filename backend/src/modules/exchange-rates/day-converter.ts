import { currencyOrOwn, noteLeftOutRate } from '../../common/utils/currency.util';
import { convertedBucket, roundToScale } from '../../common/utils/money.util';
import { todayInZone } from '../../common/utils/workspace-time-zone.util';
import { parseDay } from '../../contracts/money/day';
import { CurrencyConverter } from './currency-converter';
import type { ExchangeRatesService } from './exchange-rates.service';

/** A transaction's day under `alias`, the date its amount converts at. */
export const daySql = (alias: string): string => `TO_CHAR(${alias}.transactionDate, 'YYYY-MM-DD')`;
export const DAY_SQL = daySql('t');

/** Sums read back per currency and day, as Postgres returns them (strings). */
export type DayRow<K extends string> = { currency: string; day: string } & Record<K, string>;

/** An amount (a number or Postgres' string) in the target currency at `day`'s rate (today's without one). */
export type DayConvert = ((
  amount: number | string | null | undefined,
  currency: string | null | undefined,
  day: string | undefined,
) => number) & {
  /** Currencies left out for want of a rate, sorted. */
  readonly missing: string[];
  /** The currency a row with a blank one is in. */
  readonly own: string;
  /** The same, each with the earliest day that needed a rate. */
  readonly missingFrom: Array<{ currency: string; firstDay: string }>;
};

/**
 * Converts amounts at their own day's rate, as Reports do, so a figure on the
 * dashboard and the same figure in Reports agree. `rows` name every
 * (currency, day) that will be converted, so the rates load up front. A
 * currency without a rate is left out, not counted 1:1.
 */
export async function loadDayConverter(
  exchangeRates: ExchangeRatesService,
  target: string,
  rows: Array<{ currency: string | null | undefined; day?: string }>,
  workspaceId: string,
  timeZone?: string,
): Promise<DayConvert> {
  const today = todayInZone(timeZone ?? (await zoneOf(exchangeRates, workspaceId)));
  const own = await rowCurrency(exchangeRates, workspaceId, target);
  // A failed lookup counts as no rate, not as a failed page.
  const rates = {
    getRateOrNull: (...args: Parameters<ExchangeRatesService['getRateOrNull']>) =>
      exchangeRates.getRateOrNull(...args).catch(() => null),
  } as ExchangeRatesService;
  const converter = await CurrencyConverter.load(
    rates,
    target,
    rows.map(row => ({
      currency: currencyOrOwn(row.currency, own),
      date: row.day ?? today,
    })),
    workspaceId,
  );
  return asDayConvert(converter, today, own);
}

/**
 * The same, for a long range: one rate curve per currency instead of one
 * lookup per currency and day, which over years of rows is thousands of round
 * trips. Each day takes the latest stored quote on or before it.
 */
export async function loadDayRangeConverter(
  exchangeRates: ExchangeRatesService,
  target: string,
  rows: Array<{ currency: string | null | undefined; day: string }>,
  workspaceId: string,
  timeZone?: string,
): Promise<DayConvert> {
  const days = [...new Set(rows.map(row => row.day))].sort();
  const own = await rowCurrency(exchangeRates, workspaceId, target);
  const converter = await CurrencyConverter.loadRange(
    exchangeRates,
    target,
    rows.map(row => currencyOrOwn(row.currency, own)),
    days,
    workspaceId,
  );
  const fallback =
    days[days.length - 1] ?? todayInZone(timeZone ?? (await zoneOf(exchangeRates, workspaceId)));
  return asDayConvert(converter, fallback, own);
}

/**
 * What a row with no currency is in: the workspace's own, never the display currency the screen
 * converts to; a service without the lookup (a test double) reads it as the target.
 */
const rowCurrency = async (
  exchangeRates: ExchangeRatesService,
  workspaceId: string,
  target: string,
): Promise<string> => (await exchangeRates.workspaceCurrency?.(workspaceId)) ?? target;

/** The workspace's zone; a service without the lookup (a test double) reads as UTC. */
export const zoneOf = async (
  exchangeRates: ExchangeRatesService,
  workspaceId: string,
): Promise<string> => (await exchangeRates.workspaceTimeZone?.(workspaceId)) ?? 'UTC';

/** Today on the workspace's calendar: the day a rate "as of today" is stamped with. */
export const todayFor = async (exchangeRates: ExchangeRatesService, workspaceId: string) =>
  todayInZone(await zoneOf(exchangeRates, workspaceId));

/** The same as a `Date` at UTC midnight, for rate lookups that take one. */
export const todayDateFor = async (exchangeRates: ExchangeRatesService, workspaceId: string) =>
  parseDay(await todayFor(exchangeRates, workspaceId));

function asDayConvert(converter: CurrencyConverter, fallbackDay: string, own: string): DayConvert {
  const convert = (
    amount: number | string | null | undefined,
    currency: string | null | undefined,
    day: string | undefined,
  ) => {
    const value = typeof amount === 'number' ? amount : Number.parseFloat(amount ?? '');
    return Number.isFinite(value)
      ? converter.convert(value, currencyOrOwn(currency, own), day ?? fallbackDay)
      : 0;
  };
  Object.defineProperty(convert, 'missingFrom', { get: () => converter.missingFrom });
  Object.defineProperty(convert, 'own', { value: own });
  return Object.defineProperty(convert, 'missing', { get: () => converter.missing }) as DayConvert;
}

/** `convert`, also adding each currency it leaves out to the request's record (see `noteLeftOutRate`). */
export function notingMisses(convert: DayConvert): DayConvert {
  const noting = (...args: Parameters<DayConvert>) => {
    const value = convert(...args);
    if (value === 0) convert.missing.forEach(noteLeftOutRate);
    return value;
  };
  Object.defineProperty(noting, 'missingFrom', { get: () => convert.missingFrom });
  Object.defineProperty(noting, 'own', { value: convert.own });
  return Object.defineProperty(noting, 'missing', { get: () => convert.missing }) as DayConvert;
}

/**
 * Whether a converted row came out as a gap rather than a figure: it converted to 0 though it holds
 * money, and its currency is one the converter left out. A rated row that merely rounds to 0 (1 KRW
 * in USD) is a figure and stays one.
 */
export function wasLeftOut(
  /** `own` is what a blank row currency was converted as; a plain converter has none. */
  convert: { readonly missing: readonly string[]; readonly own?: string },
  row: { amount: number | string | null; currency: string | null },
  converted: number,
): boolean {
  const raw = (row.currency ?? '').toUpperCase();
  return (
    converted === 0 &&
    Number(row.amount) !== 0 &&
    (convert.missing.includes(raw) || convert.missing.includes(raw.trim() || (convert.own ?? '')))
  );
}

/**
 * A bucket of `count` rows that share a currency, a day and an amount, in `target`: each row is
 * converted and rounded on its own, then the rows are added, so the figure is the same however the
 * rows were grouped. Group the query by `amount` too and read `COUNT(*)` beside it.
 */
export function convertRows(
  convert: DayConvert,
  row: {
    amount: number | string | null;
    count?: number | string;
    currency: string | null;
    day?: string;
  },
  target: string,
): number {
  return convertedBucket(
    convert(row.amount, row.currency, row.day),
    Number(row.count ?? 1),
    target,
  );
}

/**
 * The rows' sum in `target`, each converted and rounded on its own (`convertRows`); null once one
 * of them is left out for want of a rate, as the rest alone would read as the whole.
 */
export function sumRowsOrNull(
  convert: DayConvert,
  rows: Array<Parameters<typeof convertRows>[1]>,
  target: string,
): number | null {
  let total = 0;
  let unrated = false;
  for (const row of rows) {
    const converted = convertRows(convert, row, target);
    unrated ||= wasLeftOut(convert, row, converted);
    total += converted;
  }
  return unrated ? null : roundToScale(total, target);
}
