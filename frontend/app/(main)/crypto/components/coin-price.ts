import { formatMoney } from '@/app/lib/format-money';

/** Pegged coins: their price only moves in the third and fourth decimals. */
const STABLECOINS = new Set([
  'USDT',
  'USDC',
  'DAI',
  'BUSD',
  'TUSD',
  'USDP',
  'FDUSD',
  'PYUSD',
  'USDE',
  'EURC',
  'EURT',
]);

/**
 * The price of one coin, wherever the Crypto page shows one. A price under one unit keeps
 * four significant digits, so a coin at $0.0000032 never reads "$0.00" beside a value of
 * thousands (#1714). A stablecoin keeps four decimals: "$1.00" bought at "$1.00" showing a
 * loss looks like a bug, "$0.9991" says where it comes from. Anything else is money as
 * usual, through `money` when the caller has its own format. Unknown (no rate to the
 * currency): a dash, never a figure under the wrong symbol.
 */
export function formatCoinPrice(
  asset: string,
  value: number | null,
  currency: string,
  locale: string,
  money?: (value: number) => string,
): string {
  if (value === null) return '—';
  // A stablecoin that lost its peg below a cent is a sub-cent coin like any other.
  if (STABLECOINS.has(asset.toUpperCase()) && Math.abs(value) >= 0.01) {
    return formatMoney(value, currency, locale, { fractionDigits: 4 });
  }
  if (value !== 0 && Math.abs(value) < 1) {
    return formatMoney(value, currency, locale, { fractionDigits: subUnitDigits(value) });
  }
  return money ? money(value) : formatMoney(value, currency, locale);
}

/** Decimals that keep four significant digits of a price under one unit, two at least. */
function subUnitDigits(value: number): number {
  const digits = Math.min(Math.max(2, 3 - Math.floor(Math.log10(Math.abs(value)))), 20);
  const shown = Math.abs(value).toFixed(digits).replace(/0+$/, '');
  return Math.max(2, shown.length - shown.indexOf('.') - 1);
}
