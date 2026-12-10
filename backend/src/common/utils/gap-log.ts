import { AsyncLocalStorage } from 'node:async_hooks';
import type { MissingRate } from '../../contracts/money/rated';

/**
 * Every rate a request asked for and did not find, with the earliest day: what lets any response
 * name where a manual rate must start, whichever module did the asking. Filled by the rate
 * lookups, read by the contract response interceptor.
 */
const storage = new AsyncLocalStorage<Map<string, MissingRate>>();

export const withGapLog = <T>(work: () => T): T => storage.run(new Map(), work);

export function logGap(currency: string, firstDay: string, to?: string): void {
  const log = storage.getStore();
  if (!log) return;
  const code = currency.toUpperCase();
  const key = to ? `${code}>${to}` : code;
  const known = log.get(key);
  if (!known || firstDay < known.firstDay) {
    log.set(key, { currency: code, firstDay, ...(to ? { to } : {}) });
  }
}

export const loggedGaps = (): MissingRate[] =>
  [...(storage.getStore()?.values() ?? [])].sort(
    (a, b) => a.currency.localeCompare(b.currency) || a.firstDay.localeCompare(b.firstDay),
  );

/** The keys under which a response names the currencies a figure lacks a rate for. */
export const GAP_CODE_KEYS = [
  'missingRates',
  'missingRateCurrencies',
  'notCountedRates',
  'unconverted',
  'unconvertedCurrencies',
  'unconvertedSpending',
] as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The currencies of a code list: bare codes, or entries that carry one. */
const codesOf = (value: unknown): string[] =>
  (Array.isArray(value) ? value : []).flatMap(item => {
    const code = isRecord(item) ? item.currency : item;
    return typeof code === 'string' ? [code.toUpperCase()] : [];
  });

/** `missing` for one object: the logged gaps of the currencies it names, or all it was asked for. */
function gapsFor(value: Record<string, unknown>, root: boolean): MissingRate[] | undefined {
  const keys = GAP_CODE_KEYS.filter(key => Array.isArray(value[key]));
  if (keys.length === 0 && !root) return undefined;
  const gaps = loggedGaps();
  if (keys.length === 0) return gaps.length > 0 ? gaps : undefined;
  const codes = new Set(keys.flatMap(key => codesOf(value[key])));
  return gaps.filter(gap => codes.has(gap.currency));
}

/**
 * Adds `missing` wherever a response names currencies without it, and to the response itself (or
 * each row of a list) when a rate was not found. The contract keeps it only where it declares it.
 */
export function fillMissing(value: unknown, root = true): unknown {
  if (Array.isArray(value)) return value.map(item => fillMissing(item, root));
  if (!isRecord(value)) return value;
  const filled = Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, fillMissing(item, false)]),
  );
  const missing = filled.missing === undefined ? gapsFor(value, root) : undefined;
  return missing ? { ...filled, missing } : filled;
}
