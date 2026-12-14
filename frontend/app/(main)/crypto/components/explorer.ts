import { isSupportedAddress } from '../hooks/address-family';
import type { CryptoTransaction } from '../hooks/useCrypto';

type Explorer = { name: string; tx: string; address: string };

const evm = (name: string, site: string): Explorer => ({
  name,
  tx: `${site}/tx/`,
  address: `${site}/address/`,
});

/** The public explorer of each chain that syncs, by the chain's name in the row. */
const EXPLORERS: Record<string, Explorer> = {
  Ethereum: evm('Etherscan', 'https://etherscan.io'),
  Base: evm('Basescan', 'https://basescan.org'),
  Arbitrum: evm('Arbiscan', 'https://arbiscan.io'),
  Optimism: evm('Optimistic Etherscan', 'https://optimistic.etherscan.io'),
  Polygon: evm('Polygonscan', 'https://polygonscan.com'),
  Tron: {
    name: 'Tronscan',
    tx: 'https://tronscan.org/#/transaction/',
    address: 'https://tronscan.org/#/address/',
  },
  Bitcoin: {
    name: 'mempool.space',
    tx: 'https://mempool.space/tx/',
    address: 'https://mempool.space/address/',
  },
  Solana: {
    name: 'Solscan',
    tx: 'https://solscan.io/tx/',
    address: 'https://solscan.io/account/',
  },
};

export type ExplorerLinks = {
  /** The explorer's own name, so a link says where it leads. */
  name: string;
  transaction: string;
  /** Null when the other side is not an address. */
  counterparty: string | null;
};

/**
 * Where a transfer can be looked up on its chain. Null for a row that is not on
 * one: typed by hand, or from an exchange's file, whose `csv:` reference is ours
 * and no explorer knows it.
 */
export function explorerLinks(transaction: CryptoTransaction): ExplorerLinks | null {
  const explorer = EXPLORERS[transaction.walletChainName ?? ''];
  const { txHash, counterparty } = transaction;
  if (!(explorer && txHash) || txHash.startsWith('csv:')) {
    return null;
  }
  return {
    name: explorer.name,
    transaction: `${explorer.tx}${encodeURIComponent(txHash)}`,
    counterparty:
      counterparty && isSupportedAddress(counterparty)
        ? `${explorer.address}${encodeURIComponent(counterparty)}`
        : null,
  };
}
