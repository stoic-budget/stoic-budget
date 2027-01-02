import { cell, FIAT, isoDate, normalizeAsset, toNumber } from './crypto-csv-cells';
import type { ExchangeEntry, ExchangeEntryKind } from './crypto-exchange-csv';

/**
 * Kraken's codes for coins staked with a bonding period, and legacy staked ETH, as listed by
 * its public Assets endpoint (`/0/public/Assets`): the coin is the one named before the number.
 */
const STAKED_CODES: Record<string, string> = {
  ETH2: 'ETH',
  ATOM21: 'ATOM',
  DOT28: 'DOT',
  FLOW14: 'FLOW',
  FLOWH: 'FLOW',
  GRT28: 'GRT',
  KAVA21: 'KAVA',
  KSM07: 'KSM',
  MATIC04: 'MATIC',
  SCRT21: 'SCRT',
  SOL03: 'SOL',
};

/**
 * Kraken's first coins with an X in front that `normalizeAsset` does not map (its pairs read
 * XXMRZUSD, XETCXXBT). Like the staked codes, they only rename the coin: the reference keeps
 * the code as before. XTZ is Tezos's own ticker.
 */
const LEGACY_CODES: Record<string, string> = {
  XXLM: 'XLM',
  XXMR: 'XMR',
  XZEC: 'ZEC',
  XETC: 'ETC',
  XMLN: 'MLN',
  XREP: 'REP',
};

/**
 * Subtypes that move the user's own coins between Kraken balances, from "How to interpret
 * Ledger history fields" (support.kraken.com/articles/360001169383); `autoallocation` is how
 * the CSV itself spells what that page calls `autoallocate`.
 */
const MOVE_SUBTYPES = new Set([
  'allocation',
  'deallocation',
  'autoallocate',
  'autoallocation',
  'migration',
  'spottostaking',
  'stakingfromspot',
  'stakingtospot',
  'spotfromstaking',
]);

/**
 * Kraken's ledger has one row per movement, and states the fee in its own column
 * rather than on a row of its own; that fee becomes a second entry here.
 */
export function kraken(columns: Map<string, number>, rows: string[][]): ExchangeEntry[] {
  const entries: ExchangeEntry[] = [];
  for (const row of rows) {
    const date = isoDate(cell(row, columns, 'time'));
    const type = cell(row, columns, 'type');
    const subtype = cell(row, columns, 'subtype').toLowerCase();
    // The reference keeps the code as before: a file read earlier must stay a repeat.
    const code = normalizeAsset(cell(row, columns, 'asset'));
    const asset = STAKED_CODES[code] ?? LEGACY_CODES[code] ?? code;
    const amount = toNumber(cell(row, columns, 'amount'));
    const fee = toNumber(cell(row, columns, 'fee'));
    const txid = cell(row, columns, 'txid');
    const reference = txid || `${date}|${type}|${code}|${amount}`;
    const exchangeId = Boolean(txid);
    if (!(date && code) || FIAT.has(asset)) {
      continue;
    }

    if (amount) {
      entries.push({
        reference,
        exchangeId,
        date,
        asset,
        amount,
        kind: krakenKind(type, subtype),
        description: subtype ? `${type} ${subtype}` : type,
      });
    }
    if (fee > 0) {
      entries.push({
        reference: `${reference}|fee`,
        exchangeId,
        date,
        asset,
        amount: -fee,
        kind: 'fee',
        description: `${type} fee`,
      });
    }
  }
  return entries;
}

function krakenKind(type: string, subtype: string): ExchangeEntryKind {
  if (MOVE_SUBTYPES.has(subtype)) {
    return 'move';
  }
  if (subtype === 'reward') {
    return 'earn';
  }
  const value = type.toLowerCase();
  if (/staking|earn|reward|dividend/.test(value)) {
    return 'earn';
  }
  if (/deposit|withdrawal|transfer/.test(value)) {
    return 'move';
  }
  return 'trade';
}
