import type { ExchangeEntry, ExchangeName } from './crypto-exchange-csv';

/**
 * Which imported earnings are staking income: interest and rewards the exchange paid. The
 * AddCryptoReward migration applies the same names to the rows already stored.
 */
const REWARD_NAMES: Record<ExchangeName, (description: string) => boolean> = {
  Binance: description =>
    /interest|reward|earn|distribution|airdrop|dividend/i.test(description) &&
    // Coins going into Simple Earn and back, and a token changing its name, are no reward.
    !/^simple earn .*(subscription|redemption)|token swap/i.test(description),
  Coinbase: description => /reward|income|interest|inflation/i.test(description.split(' — ')[0]),
  // A bare `earn` is left out: before the subtype was read, moves into Earn were stored so too.
  Kraken: description => /^staking$| reward$/i.test(description),
};

export function isReward(exchange: ExchangeName, entry: ExchangeEntry): boolean {
  return entry.kind === 'earn' && entry.amount > 0 && REWARD_NAMES[exchange](entry.description);
}

/**
 * A Binance Simple Earn subscription or redemption. The coins stay in the account, and an export
 * of the Spot account states one side of it only, so no balance counts it.
 */
export function isSimpleEarn(exchange: ExchangeName, entry: ExchangeEntry): boolean {
  return (
    exchange === 'Binance' && /^simple earn .*(subscription|redemption)/i.test(entry.description)
  );
}
