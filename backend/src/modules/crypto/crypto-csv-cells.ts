import { formatDay } from '../../contracts/money/day';

/** Reading one cell of an exchange's CSV. */

/**
 * Kraken's own spellings, which no other exchange uses: its first coins keep an X in front
 * (pairs such as XXMRZUSD, XETCXXBT), its fiat a Z. XTZ is Tezos itself, not an X-coded one.
 */
const KRAKEN_ASSETS: Record<string, string> = {
  XXBT: 'BTC',
  XBT: 'BTC',
  XETH: 'ETH',
  XXDG: 'DOGE',
  XDG: 'DOGE',
  XLTC: 'LTC',
  XXRP: 'XRP',
  XXLM: 'XLM',
  XXMR: 'XMR',
  XZEC: 'ZEC',
  XETC: 'ETC',
  XMLN: 'MLN',
  XREP: 'REP',
  ZUSD: 'USD',
  ZEUR: 'EUR',
  ZGBP: 'GBP',
  ZCAD: 'CAD',
  ZAUD: 'AUD',
  ZJPY: 'JPY',
  ZCHF: 'CHF',
};

/** Money on the exchange is not a holding we can price; those rows are skipped. */
export const FIAT = new Set([
  ...['USD', 'EUR', 'GBP', 'CHF', 'KZT', 'PLN', 'CZK', 'SEK', 'NOK', 'DKK'],
  // Not every ISO code: RON, GEL and MNT are listed coins too.
  ...['CAD', 'AUD', 'JPY'],
]);

export function cell(row: string[], columns: Map<string, number>, name: string): string {
  const index = columns.get(name);
  return index === undefined ? '' : (row[index] ?? '').trim();
}

/** `XXBT` → `BTC`, `ETH.S` (staked) → `ETH`. */
export function normalizeAsset(value: string): string {
  const ticker = value.trim().toUpperCase().split('.')[0];
  return KRAKEN_ASSETS[ticker] ?? ticker;
}

/** The leading date of an ISO or `YYYY-MM-DD HH:MM:SS` timestamp. */
export function isoDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (match) {
    return `${match[1]}-${match[2]}-${match[3]}`;
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? '' : formatDay(parsed);
}

export function toNumber(value: string): number {
  const parsed = Number(value.replace(/[^\d.eE+-]/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
}
