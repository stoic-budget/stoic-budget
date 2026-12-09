import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Where a currency comes from when the amount itself does not carry one.
 *
 * Every amount in this system belongs to a workspace, and the workspace's own
 * currency is the answer in all but one case: a workspace created before the
 * currency became required, or one whose stored code is not a currency at all.
 * `DEFAULT_CURRENCY` covers that one case for the whole installation.
 *
 * There is deliberately no other hardcoded currency in the codebase: a
 * self-hoster in any country gets their own currency, not whichever one the
 * first developer happened to type.
 */

const FALLBACK_CURRENCY = 'USD';

/** ISO 4217 alphabetic codes are three letters; crypto tickers are not currencies here. */
const CURRENCY_CODE = /^[A-Z]{3}$/;

/** The installation-wide default, from `DEFAULT_CURRENCY`, or USD when unset. */
export function appDefaultCurrency(): string {
  return normalize(process.env.DEFAULT_CURRENCY) ?? FALLBACK_CURRENCY;
}

/**
 * Trims and upper-cases a currency code, falling back when it is missing or is
 * not a three-letter code. Pass a `fallback` to keep a nearer source of truth
 * (a wallet's or a statement's currency, say) ahead of the installation default.
 */
export function currencyCodeOrDefault(
  value: string | null | undefined,
  fallback: string = appDefaultCurrency(),
): string {
  return normalize(value) ?? fallback;
}

/**
 * The code a row carries, as it is (trimmed, upper case), or `own` when it carries none. A code that
 * is not a real currency stays itself: it has no rate, so a total shows a dash instead of silently
 * counting the row in another currency.
 */
export function currencyOrOwn(value: string | null | undefined, own: string): string {
  return (
    String(value ?? '')
      .trim()
      .toUpperCase() || own
  );
}

/**
 * The code a row carries exactly as it was scanned (no trimming, no case change), or `own` when it
 * carries none. What `fillOwnCurrency` leaves in an answer, for the callers that build candidates
 * from rows (the receipt matcher): a code that is not a currency shows as scanned, and the matcher
 * compares codes without case anyway.
 */
export function currencyAsScanned(value: string | null | undefined, own: string): string {
  return String(value ?? '').trim() ? String(value) : own;
}

/**
 * Rows answered to a client: one with no currency is in the workspace's, so the page never reads an
 * empty code and falls back to another currency. Only answers use this, never a row that is saved.
 */
export function fillOwnCurrency<T extends { currency?: string | null }>(
  rows: T[],
  own: string,
): T[] {
  for (const row of rows) {
    if (!String(row.currency ?? '').trim()) {
      row.currency = own;
    }
  }
  return rows;
}

function normalize(value: string | null | undefined): string | null {
  const normalized = String(value ?? '')
    .trim()
    .toUpperCase();
  return CURRENCY_CODE.test(normalized) ? normalized : null;
}

/**
 * The currencies one request met without a rate (#787), kept per call (async
 * context) so two requests at once never mix them. `beginMissingRates` starts
 * the record; `noteMissingRate` adds a currency and answers the face-value
 * rate (1) the caller used to get silently; `withMissingRates` adds the
 * record to a list already found. `noteLeftOutRate` and `withLeftOutRates` do
 * the same for amounts left out (counted 0) instead (#1116). Outside a started
 * record, nothing is kept.
 *
 * Start it after the function's first `await`: before it, `enterWith` would
 * also mark the caller's context and the work it starts next.
 */
const missingRatesStore = new AsyncLocalStorage<{ faceValue: Set<string>; leftOut: Set<string> }>();

export function beginMissingRates(): void {
  missingRatesStore.enterWith({ faceValue: new Set(), leftOut: new Set() });
}

/** Starts a record unless the caller already has one (a forecast asking for commitments). */
export function ensureMissingRates(): void {
  if (!missingRatesStore.getStore()) beginMissingRates();
}

export function noteMissingRate(currency: string): number {
  missingRatesStore.getStore()?.faceValue.add(currency.toUpperCase());
  return 1;
}

export function noteLeftOutRate(currency: string): void {
  missingRatesStore.getStore()?.leftOut.add(currency.toUpperCase());
}

/** `found` and the currencies noted as left out, sorted. */
export function withLeftOutRates(found: readonly string[] = []): string[] {
  return [...new Set([...found, ...(missingRatesStore.getStore()?.leftOut ?? [])])].sort();
}

export function withMissingRates(found: string[]): string[] {
  const noted = [...(missingRatesStore.getStore()?.faceValue ?? [])].filter(
    code => !found.includes(code),
  );
  // The list as found keeps its order (most rows first); the noted ones follow.
  return [...found, ...noted.sort()];
}
