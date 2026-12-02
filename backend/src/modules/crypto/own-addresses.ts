import { deriveAddresses, isExtendedKey } from './bitcoin-xpub';
import { BITCOIN_CHAIN_ID } from './crypto.constants';

/**
 * How far down each branch of a Bitcoin extended key an address still counts as
 * the user's own (#695). A fixed window, so nothing is stored and no migration is
 * needed: the sync's own gap-limit walk reads at most this many per branch too.
 * An address past it is read as a stranger's, and a send to it stays a sale.
 */
export const OWN_ADDRESS_WINDOW = 200;

/**
 * Every address a wallet stands for. A Bitcoin extended key is a whole wallet
 * whose addresses are derived offline (receiving and change branch); any other
 * wallet is the one address it holds. Derivation is not free, so callers compute
 * the list once per call and reuse it.
 */
export function ownAddressesOf(wallet: {
  address: string | null;
  chainId?: number | null;
}): string[] {
  if (!wallet.address) return [];
  if (wallet.chainId === BITCOIN_CHAIN_ID && isExtendedKey(wallet.address)) {
    return ([0, 1] as const).flatMap(chain =>
      deriveAddresses(wallet.address as string, { chain, from: 0, count: OWN_ADDRESS_WINDOW }),
    );
  }
  return [wallet.address];
}
