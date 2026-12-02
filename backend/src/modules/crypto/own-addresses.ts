import { Logger } from '@nestjs/common';
import { deriveAddresses, isExtendedKey } from './bitcoin-xpub';
import { BITCOIN_CHAIN_ID } from './crypto.constants';

/**
 * How far down each branch of a Bitcoin extended key an address still counts as
 * the user's own (#695). A fixed window, so nothing is stored and no migration is
 * needed: the sync's own gap-limit walk reads at most this many per branch too.
 * An address past it is read as a stranger's, and a send to it stays a sale.
 */
export const OWN_ADDRESS_WINDOW = 200;

/** Keys kept derived. An extended key never changes, so an entry never goes stale. */
const CACHE_LIMIT = 200;
const derivedByKey = new Map<string, string[]>();
const logger = new Logger('OwnAddresses');

/** Test hook: forget what was derived. */
export function clearOwnAddressCache(): void {
  derivedByKey.clear();
}

function derivedFor(key: string): string[] {
  const cached = derivedByKey.get(key);
  if (cached) {
    // Re-insert so the least recently used key is the first one in the Map.
    derivedByKey.delete(key);
    derivedByKey.set(key, cached);
    return cached;
  }
  let derived: string[];
  try {
    derived = ([0, 1] as const).flatMap(chain =>
      deriveAddresses(key, { chain, from: 0, count: OWN_ADDRESS_WINDOW }),
    );
  } catch {
    // Remembered like a success, so the warning is written once per key.
    logger.warn('An extended key on the Bitcoin chain could not be derived; counted as itself');
    derived = [key];
  }
  derivedByKey.set(key, derived);
  if (derivedByKey.size > CACHE_LIMIT) {
    derivedByKey.delete(derivedByKey.keys().next().value as string);
  }
  return derived;
}

/**
 * Every address a wallet stands for. A Bitcoin extended key is a whole wallet
 * whose addresses are derived offline (receiving and change branch); any other
 * wallet is the one address it holds. Never throws: a key that cannot be derived
 * (a stored value that is no longer a key) counts as the one string it is, and is
 * logged once without the key. The result is shared, so callers must not change it.
 */
export function ownAddressesOf(wallet: {
  address: string | null;
  chainId?: number | null;
}): string[] {
  if (!wallet.address) return [];
  if (wallet.chainId === BITCOIN_CHAIN_ID && isExtendedKey(wallet.address)) {
    return derivedFor(wallet.address);
  }
  return [wallet.address];
}
