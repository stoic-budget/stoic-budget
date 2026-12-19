import type { ReturnsRange } from './helpers/roi-url-state';
import type { ReturnsData, ReturnsFlag, ReturnsSource } from './hooks/useReturns';

/** `+4.2 %`, `−1 %`, `0 %` in the reader's locale; a dash when there is no figure. */
export function formatSignedPercent(value: number | null, locale: string): string {
  if (value === null) {
    return '—';
  }
  return new Intl.NumberFormat(locale, {
    style: 'percent',
    signDisplay: 'exceptZero',
    maximumFractionDigits: 1,
  }).format(value / 100);
}

/** The preset's short label; `all` is a word and comes from the dictionary. */
export function rangeLabel(range: ReturnsRange, allLabel: string): string {
  switch (range) {
    case '30d':
      return '1M';
    case 'ytd':
      return 'YTD';
    case 'all':
      return allLabel;
    default:
      return range.toUpperCase();
  }
}

/** Nothing to show at all: no account, no metal, no coin. */
export function hasNothingToShow(data: ReturnsData): boolean {
  return data.sources.length === 0;
}

/** A line in the return with money in it at some point: not an account just opened. */
function counts(source: ReturnsSource): boolean {
  const { startValue, endValue, contributions, withdrawals, income } = source;
  const figures = [startValue, endValue, contributions, withdrawals, income];
  return source.includedInReturn && figures.some(Boolean);
}

/**
 * Lines are listed but the return holds nothing, so the headline figures would
 * be zeros summed over nothing. A missing rate is not that: its figures are dashes.
 */
export function nothingCounted(data: ReturnsData): boolean {
  // The server's answer has no figures at all (#1377): with only crypto listed there is nothing
  // to explain; with an account left out, the cards say why and name what is held.
  if (unmeasuredReason(data) === 'none' && onlyCrypto(data)) {
    return true;
  }
  const { gain, netInvested } = data.summary;
  return gain !== null && !netInvested && !data.sources.some(counts);
}

/** Crypto alone is never in a return, whatever the window. */
export function onlyCrypto(data: ReturnsData): boolean {
  return data.sources.length > 0 && data.sources.every(source => source.kind === 'crypto');
}

/**
 * Lines held but left out of the headline, which covers only the lines in the
 * return (#1377). Crypto is not here: it has its own caption.
 */
export function leftOutOfReturn(data: ReturnsData): ReturnsSource[] {
  return data.sources.filter(source => !source.includedInReturn && source.kind !== 'crypto');
}

/** The currencies with no rate the answer names, for one line or for all of them. */
export function missingRateCurrencies(data: ReturnsData, sourceId?: string): string[] {
  const named = data.flags
    .filter(
      flag => flag.code === 'missing_fx' && (sourceId === undefined || flag.sourceId === sourceId),
    )
    .flatMap(flag => flag.detail?.split(', ') ?? []);
  const gaps = sourceId === undefined ? data.missing.map(gap => gap.currency) : [];
  return [...new Set([...named, ...gaps])].sort();
}

/**
 * Why the headline has no figures, read from the answer itself: a missing
 * rate, or no line in the return. Null while it has them.
 */
export function unmeasuredReason(data: ReturnsData): 'rate' | 'none' | null {
  if (data.summary.endValue !== null) {
    return null;
  }
  return missingRateCurrencies(data).length > 0 ? 'rate' : 'none';
}

/** Crypto is listed but never in the return; the headline should say so when it is there. */
export function excludesCrypto(data: ReturnsData): boolean {
  return data.sources.some(source => source.kind === 'crypto');
}

/**
 * The name a flag refers to: the holding, lot or currency the server named,
 * or else the line it belongs to.
 */
export function flagSubject(
  flag: ReturnsFlag,
  sources: ReturnsSource[],
  sourceName: (source: ReturnsSource) => string,
): string {
  if (flag.detail) {
    return flag.detail;
  }
  const source = sources.find(entry => entry.id === flag.sourceId);
  return source ? sourceName(source) : '';
}
